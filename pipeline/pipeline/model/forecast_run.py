"""pipeline forecast: the forecast, its back-test, the bottleneck flags and the reform
scorecard. Reads core, writes core tables, then refreshes their mart views in one transaction.
Refuses to run after a stopped reconciliation (decision B)."""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path

import numpy as np
import pandas as pd
import psycopg
import yaml

from pipeline.fiscal import fiscal_year
from pipeline.marts import check_reconciled
from pipeline.model import flags as fl
from pipeline.model import forecast as fc
from pipeline.settings import REPO_ROOT

CONFIG_PATH = REPO_ROOT / "pipeline" / "config" / "model.yaml"
VIEWS = (
    "mart.forecast",
    "mart.forecast_backtest",
    "mart.bottleneck_measures",
    "mart.bottleneck_flags",
    "mart.reform_scorecard",
)
METHOD = (
    "City-financed homes: today's visible pipeline plus new projects at the pace of the 24 "
    "months before the as-of day. Required-share homes: the pace of the 24 months before the "
    "as-of day. Each fiscal year's pace swings as much as past years did."
)


def load_config(path: Path = CONFIG_PATH) -> dict:
    return yaml.safe_load(path.read_text())


# ------------------------------------------------------------------------------ reading

PROJECTS_SQL = """
select project_id, channel, rule_id, path, is_candidate, is_new_construction, start_date,
       counted_homes, visible_on, quality_grade
from core.projects
"""
PIPELINE_SPANS_SQL = """
select project_id, stage, entered_on, exited_on
from core.stage_spans
where building_id is null and stage in ('precertification', 'land_use_review', 'predevelopment')
"""
# Every new construction span, as mart.stage_benchmarks scopes them: down payment assistance
# left out; a building span uses the building's grade and homes.
FLAG_SPANS_SQL = """
select s.stage, s.project_id, s.building_id, s.entered_on, s.exited_on, s.is_open,
       s.is_estimated, s.days, p.channel, p.path, p.is_candidate, p.community_district,
       coalesce(b.quality_grade, p.quality_grade) as grade,
       coalesce(case when s.building_id is null then p.counted_homes else b.counted_homes end, 0)
         as homes
from core.stage_spans s
join core.projects p using (project_id)
left join core.buildings b on b.building_id = s.building_id
where p.is_new_construction and p.rule_id is distinct from 'down_payment_assistance'
  and coalesce(b.is_new_construction, true)
"""
MILESTONES_SQL = (
    "select project_id, building_id, milestone, occurred_on, is_estimated from core.milestones"
)


def _frame(conn: psycopg.Connection, sql: str) -> pd.DataFrame:
    with conn.cursor() as cur:
        cur.execute(sql)
        columns = [c.name for c in cur.description]
        return pd.DataFrame(cur.fetchall(), columns=columns)


def _timestamps(frame: pd.DataFrame, *columns: str) -> pd.DataFrame:
    for column in columns:
        frame[column] = pd.to_datetime(frame[column])
    return frame


@dataclass
class Data:
    as_of: date
    projects: pd.DataFrame
    pipeline_spans: pd.DataFrame
    flag_spans: pd.DataFrame
    milestones: pd.DataFrame
    benchmarks: dict[str, dict]
    reforms: list[dict]
    fast_track: set[int]
    rules: pd.DataFrame
    ramp: dict[int, int]


def read(conn: psycopg.Connection) -> Data:
    as_of = conn.execute("select core.production_data_through()").fetchone()[0]
    if as_of is None:
        raise RuntimeError("no production data: run `pipeline ingest` and `pipeline link` first")
    flag_spans = _timestamps(_frame(conn, FLAG_SPANS_SQL), "entered_on", "exited_on")
    flag_spans["is_open"] = flag_spans.is_open.astype(bool)
    flag_spans["is_estimated"] = flag_spans.is_estimated.astype(bool)
    flag_spans["is_candidate"] = flag_spans.is_candidate.astype(bool)
    flag_spans["homes"] = pd.to_numeric(flag_spans.homes)
    flag_spans["days"] = pd.to_numeric(flag_spans.days)
    milestones = _timestamps(_frame(conn, MILESTONES_SQL), "occurred_on")
    milestones["is_estimated"] = milestones.is_estimated.astype(bool)
    benchmarks = {
        r["measure"]: r
        for r in _frame(conn, "select * from core.published_benchmarks").to_dict("records")
    }
    for row in benchmarks.values():
        for key in ("value_low", "value_high"):
            row[key] = None if row[key] is None else float(row[key])
    reforms = _frame(conn, "select * from core.reforms order by reform_id").to_dict("records")
    for r in reforms:
        for key in ("target_days", "saving_days"):
            r[key] = None if r[key] is None or pd.isna(r[key]) else float(r[key])
    fast_track = set(
        _frame(
            conn, "select community_district from core.districts where fast_track"
        ).community_district.astype(int)
    )
    rules = _frame(conn, "select rule_id, confidence from core.counting_rules")
    ramp = dict(
        conn.execute(
            "select fiscal_year, value from core.targets "
            "where metric = 'new_affordable' and fiscal_year is not null"
        ).fetchall()
    )
    return Data(
        as_of=as_of,
        projects=_frame(conn, PROJECTS_SQL),
        pipeline_spans=_frame(conn, PIPELINE_SPANS_SQL),
        flag_spans=flag_spans,
        milestones=milestones,
        benchmarks=benchmarks,
        reforms=reforms,
        fast_track=fast_track,
        rules=rules,
        ramp=ramp,
    )


# ------------------------------------------------------------------------------ running


def lowest_confidence(rules: pd.DataFrame, rule_ids: list[str]) -> str | None:
    order = ["low", "medium", "medium_high", "high"]
    found = [c for c in rules[rules.rule_id.isin(rule_ids)].confidence if c in order]
    return min(found, key=order.index) if found else None


def actual_starts(projects: pd.DataFrame, rules: tuple[str, ...], years: list[int]) -> dict:
    """Homes started per fiscal year by housing agency projects under these rules."""
    p = projects[projects.rule_id.isin(rules) & ~projects.is_candidate.astype(bool)]
    p = p[p.start_date.notna()]
    by_year = p.groupby(p.start_date.map(fiscal_year)).counted_homes.sum()
    return {y: int(by_year.get(y, 0)) for y in years}


@dataclass
class ForecastResult:
    live: pd.DataFrame
    backtest: pd.DataFrame
    live_inputs: fc.Inputs
    backtest_inputs: fc.Inputs
    measures: pd.DataFrame
    flags: pd.DataFrame
    scorecard: pd.DataFrame
    seconds: float

    @property
    def backtest_passed(self) -> bool:
        return bool(self.backtest.is_within_band.dropna().all())


def _frame_rows(summary: pd.DataFrame, settings: fc.Settings, rules: pd.DataFrame) -> pd.DataFrame:
    city, required = list(settings.city_rules), list(settings.required_rules)
    by_channel = {"city_financed": city, "required_share": required, "all": city + required}
    out = summary.copy()
    out["rule_ids"] = out.channel.map(lambda c: sorted(by_channel[c]))
    out["lowest_confidence"] = out.channel.map(lambda c: lowest_confidence(rules, by_channel[c]))
    out["runs"] = settings.runs
    out["method"] = METHOD
    return out


def run_all(data: Data, config: dict, today: date) -> ForecastResult:
    began = time.monotonic()
    settings = fc.Settings.from_config(config)

    live_inputs = fc.prepare(data.projects, data.pipeline_spans, data.as_of, settings)
    live = _frame_rows(fc.summarize(fc.simulate(live_inputs, settings)), settings, data.rules)
    live["kind"], live["as_of"] = "live", data.as_of
    live["actual_homes"], live["is_within_band"] = None, None

    back_as_of = fc.as_date(config["forecast"]["backtest"]["as_of"])
    check_years = [int(y) for y in config["forecast"]["backtest"]["check_years"]]
    back_inputs = fc.prepare(data.projects, data.pipeline_spans, back_as_of, settings)
    back = _frame_rows(fc.summarize(fc.simulate(back_inputs, settings)), settings, data.rules)
    back = back[back.fiscal_year.isin(check_years)].copy()
    projects = data.projects.assign(start_date=pd.to_datetime(data.projects.start_date))
    city = actual_starts(projects, settings.city_rules, check_years)
    required = actual_starts(projects, settings.required_rules, check_years)
    actual = {
        "city_financed": city,
        "required_share": required,
        "all": {y: city[y] + required[y] for y in check_years},
    }
    back["actual_homes"] = [
        actual[c][y] for c, y in zip(back.channel, back.fiscal_year, strict=True)
    ]
    back["is_within_band"] = (back.actual_homes >= back.p10) & (back.actual_homes <= back.p90)
    back["kind"], back["as_of"] = "backtest", back_as_of

    flag_settings = config["flags"]
    window = fl.Window.ending(
        data.as_of, int(flag_settings["window_months"]), int(flag_settings["queue_lookback_months"])
    )
    reforms = fl.resolve_targets(data.reforms, data.benchmarks)
    measured = fl.measures(
        flag_settings, data.flag_spans, data.milestones, data.benchmarks, reforms, window
    )
    flagged = fl.flags(measured, flag_settings, window)
    scorecard = fl.reform_scorecard(
        reforms, flag_settings, data.flag_spans, data.fast_track, window, today
    )
    return ForecastResult(
        live, back, live_inputs, back_inputs, measured, flagged, scorecard,
        time.monotonic() - began,
    )  # fmt: skip


# ------------------------------------------------------------------------------ writing

FORECAST_COLUMNS = [
    "run_at", "kind", "as_of", "scenario", "fiscal_year", "channel", "runs", "p10", "p50",
    "p90", "first_fiscal_year", "cumulative_p10", "cumulative_p50", "cumulative_p90",
    "pipeline_p50", "arrivals_p50", "actual_homes", "is_within_band", "rule_ids",
    "lowest_confidence", "method",
]  # fmt: skip
MEASURE_COLUMNS = [
    "run_at", "stage", "stage_order", "measure", "measure_order", "value", "unit", "threshold",
    "red_when", "compared_with", "benchmark_measure", "source_url", "status", "basis_count",
    "population", "note", "window_start", "window_end",
]  # fmt: skip
FLAG_COLUMNS = [
    "run_at", "stage", "stage_order", "red_count", "measured_count", "flag_threshold",
    "is_flagged", "window_start", "window_end", "note",
]  # fmt: skip
SCORECARD_COLUMNS = [
    "run_at", "reform_id", "name", "stage", "applies_to", "target_days", "target_text",
    "baseline_days", "baseline_text", "start_date", "start_basis", "status",
    "recent_median_days", "recent_spans", "since_start_median_days", "since_start_spans",
    "source", "source_url", "window_start", "window_end", "note",
]  # fmt: skip


def _clean(value):
    if value is None:
        return None
    if isinstance(value, list | tuple):
        return list(value)
    if isinstance(value, pd.Timestamp):
        # A time-zone-aware timestamp is a moment (the run time); keep it whole.
        # A plain one holds a calendar date, such as the data's as-of date.
        return value.to_pydatetime() if value.tzinfo is not None else value.date()
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        return None if np.isnan(value) else float(value)
    if isinstance(value, np.bool_):
        return bool(value)
    if isinstance(value, float) and np.isnan(value):
        return None
    return value


def _copy(cur, table: str, frame: pd.DataFrame, columns: list[str]) -> None:
    with cur.copy(f"copy {table} ({', '.join(columns)}) from stdin") as copy:
        for row in frame[columns].itertuples(index=False, name=None):
            copy.write_row(tuple(_clean(v) for v in row))


def write(conn: psycopg.Connection, result: ForecastResult) -> None:
    """Replace the core tables and refresh their views in one transaction."""
    run_at = datetime.now(UTC)
    frames = {
        "core.forecast": (pd.concat([result.live, result.backtest]), FORECAST_COLUMNS),
        "core.bottleneck_measures": (result.measures, MEASURE_COLUMNS),
        "core.bottleneck_flags": (result.flags, FLAG_COLUMNS),
        "core.reform_scorecard": (result.scorecard, SCORECARD_COLUMNS),
    }
    with conn.cursor() as cur:
        for table, (frame, columns) in frames.items():
            frame = frame.assign(run_at=run_at)
            if "scenario" in columns and "scenario" not in frame:
                frame = frame.assign(scenario="as_is")
            cur.execute(f"delete from {table}")
            _copy(cur, table, frame, columns)
        for view in VIEWS:
            cur.execute(f"refresh materialized view {view}")
    conn.commit()


def run(
    conn: psycopg.Connection, config: dict | None = None, today: date | None = None
) -> tuple[ForecastResult, Data]:
    """Refuse after a stopped reconciliation; otherwise compute, write and refresh."""
    check_reconciled(conn)
    config = config or load_config()
    data = read(conn)
    result = run_all(data, config, today or date.today())
    write(conn, result)
    return result, data


# ------------------------------------------------------------------------------ report

CHANNEL_WORDS = {
    "city_financed": "City-financed",
    "required_share": "Required share",
    "all": "All new affordable homes",
}
STAGE_WORDS = {
    "precertification": "Pre-certification",
    "land_use_review": "Land use review",
    "predevelopment": "Pre-development",
    "permitting": "Permitting",
    "construction": "Construction",
    "lease_up": "Lease-up",
    fc.VISIBLE_STAGE: "Seen to start (as-of-right and unknown path)",
}
STATUS_WORDS = {
    "red": "red",
    "clear": "clear",
    "not_measured": "not measured",
    "context": "context",
    "not_started": "not started",
    "no_start_date": "no start date published",
    "too_early": "too early to judge",
    "within_target": "within target",
    "above_target": "above target",
    "not_tracked": "not tracked in our sources",
}


def _long_date(d: date) -> str:
    return f"{d:%B} {d.day}, {d.year}"


def _n(value) -> str:
    return "none" if value is None or pd.isna(value) else f"{round(float(value)):,}"


def _band(row) -> str:
    return f"{_n(row.p10)} to {_n(row.p90)} ({_n(row.p50)})"


def _measure(row) -> str:
    if row.status == "not_measured" or row.value is None or pd.isna(row.value):
        return "not measured"
    if row.measure == "median_days":
        text = f"{_n(row.value)} days against {_n(row.threshold)}"
    elif row.measure == "flow_ratio":
        # A third decimal when two would hide which side of the line the value is on.
        text = f"{row.value:.2f}"
        if row.value != row.threshold and round(row.value, 2) == row.threshold:
            text = f"{row.value:.3f}"
    else:
        text = (
            f"{row.value * 100:+.0f} percent"
            if row.measure == "queue_trend"
            else (f"{row.value * 100:.0f} percent")
        )
    return f"{text}, {STATUS_WORDS[row.status]}" if row.status in ("red", "clear") else text


def markdown(result: ForecastResult, data: Data, config: dict, today: date) -> str:
    runs = int(config["forecast"]["runs"])
    live_in, back_in = result.live_inputs, result.backtest_inputs
    lines = [
        "# Forecast, bottleneck flags and reform scorecard",
        "",
        f"Run on {_long_date(today)}. The forecast starts from {_long_date(data.as_of)}, the last "
        "day the housing agency's production data covers. "
        f"{runs:,} simulated runs of the as-is scenario (today's pace and waiting times). "
        "Ranges are the 10th to 90th percentiles of the runs, with the median in brackets. "
        "Generated by `pipeline forecast`.",
        "",
        "## Back-test",
        "",
        f"The same procedure from {_long_date(back_in.as_of)}, with every start, stage end and "
        "record after that day hidden. It passes when each actual year falls inside the range.",
        "",
        "| Channel | Fiscal year | Actual homes started | Forecast range (median) | Inside the range |",
        "|---|---|---|---|---|",
    ]
    for row in result.backtest.sort_values(["channel", "fiscal_year"]).itertuples():
        inside = "yes" if row.is_within_band else "no"
        lines.append(
            f"| {CHANNEL_WORDS[row.channel]} | {row.fiscal_year} | {_n(row.actual_homes)} | "
            f"{_band(row)} | {inside} |"
        )
    verdict = (
        "**Passed: every actual year is inside the forecast range.**"
        if result.backtest_passed
        else "**Missed: at least one actual year is outside the forecast range. Explain the miss "
        "and adjust the method before relying on the forecast.**"
    )
    lines += ["", verdict, ""]

    live = result.live
    lines += [
        "## Homes started each fiscal year",
        "",
        "| Fiscal year | City-financed | Required share | All | Ramp target | "
        "All, cumulative since Fiscal Year 2027 | Cumulative target |",
        "|---|---|---|---|---|---|---|",
    ]
    cumulative_target = 0
    for year in sorted(live.fiscal_year.unique()):
        rows = {r.channel: r for r in live[live.fiscal_year == year].itertuples()}
        target = data.ramp.get(int(year))
        cumulative_target += target or 0
        every = rows["all"]
        cumulative = (
            f"{_n(every.cumulative_p10)} to {_n(every.cumulative_p90)} ({_n(every.cumulative_p50)})"
        )
        lines.append(
            f"| {year} | {_band(rows['city_financed'])} | {_band(rows['required_share'])} | "
            f"{_band(every)} | {_n(target)} | {cumulative} | {_n(cumulative_target)} |"
        )
    last = live[(live.channel == "all")].sort_values("fiscal_year").iloc[-1]
    lines += [
        "",
        f"By the end of Fiscal Year {int(last.fiscal_year)} the runs reach "
        f"{_n(last.cumulative_p10)} to {_n(last.cumulative_p90)} homes "
        f"(median {_n(last.cumulative_p50)}), against the goal of 200,000. Required-share homes "
        "follow the past two years' pace; there is no pipeline model for them at launch.",
        "",
        "## What drives it",
        "",
    ]
    pipe = live_in.pipeline
    known = pipe.homes.notna()
    lines.append(
        f"- **Visible pipeline on {_long_date(live_in.as_of)}:** {len(pipe)} city-financed "
        f"projects seen but not started ({int((pipe.group == 'rezoning').sum())} on the rezoning "
        f"path). {int(known.sum())} state a number of homes, {_n(pipe.homes[known].sum())} in all; "
        f"the other {int((~known).sum())} are given sizes drawn from past projects on the same path."
    )
    rates = live_in.rates
    lines.append(
        "- **Arrivals a year, from the 24 months before the as-of day:** "
        f"{rates['rezoning'] * 12:.1f} rezoning projects, {rates['visible'] * 12:.1f} projects "
        f"first seen in pre-development, {rates['at_start'] * 12:.1f} city-financed projects with "
        f"no earlier record (they arrive at their start), and {rates['required_share'] * 12:.0f} "
        "required-share projects."
    )
    lines += [
        "",
        "| Stage | Projects that ended it | Still waiting | Median wait (days) | "
        "Share still waiting after the longest wait that ended |",
        "|---|---|---|---|---|",
    ]
    for stage, curve in live_in.survival.items():
        lines.append(
            f"| {STAGE_WORDS[stage]} | {curve.events:,} | {curve.censored:,} | "
            f"{_n(curve.median_days)} | {curve.never_share * 100:.0f} percent |"
        )
    for channel, factors in live_in.swings.items():
        lines.append("")
        lines.append(
            f"Year-to-year swing, {CHANNEL_WORDS[channel].lower()}: factors from "
            f"{factors.min():.2f} to {factors.max():.2f} ({factors.size} past years)."
        )
    for note in live_in.notes:
        lines += ["", note]

    window = result.flags.iloc[0]
    lines += [
        "",
        "## Bottleneck flags",
        "",
        f"Measured over {_long_date(window.window_start)} to {_long_date(window.window_end)}. "
        "A stage is flagged when two or more measures are red.",
        "",
        "| Stage | Median time in stage | Flow ratio | Queue trend | Stalled share | "
        "Share of the real clock | Flagged |",
        "|---|---|---|---|---|---|---|",
    ]
    m = result.measures
    for flag in result.flags.itertuples():
        cells = []
        for measure in fl.MEASURES:
            row = m[(m.stage == flag.stage) & (m.measure == measure)].iloc[0]
            cells.append(_measure(row))
        flagged = "yes" if flag.is_flagged else f"no ({flag.red_count} red)"
        lines.append(f"| {STAGE_WORDS[flag.stage]} | " + " | ".join(cells) + f" | {flagged} |")

    lines += [
        "",
        "## Reform scorecard",
        "",
        "| Reform | Target | Start date | Status | Median in the last 12 months (spans) |",
        "|---|---|---|---|---|",
    ]
    for r in result.scorecard.itertuples():
        start = (
            _long_date(r.start_date)
            if r.start_date is not None and pd.notna(r.start_date)
            else "none published"
        )
        median = (
            f"{_n(r.recent_median_days)} days ({r.recent_spans})" if r.recent_spans else "no spans"
        )
        lines.append(
            f"| {r.name} | {_n(r.target_days)} days | {start} | {STATUS_WORDS[r.status]} | "
            f"{median} |"
        )
    lines += ["", f"Run time: {result.seconds:.1f} seconds.", ""]
    return "\n".join(lines)
