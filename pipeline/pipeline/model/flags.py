"""Bottleneck flags and the reform scorecard (build plan section 8; DECISIONS.md, milestone 5).

Five measures per stage on the conveyor, with thresholds from pipeline/config/model.yaml:

- median days of spans closed in the window (grades A and B), against the published
  benchmark, or against a reform's target once it has started and enough spans that entered
  after its start have closed;
- flow ratio: homes leaving the stage divided by homes entering it, in the window;
- queue trend: homes in the stage at the window's end against 6 months earlier;
- stalled share: spans in the stage past its 80th percentile with no new milestone since they
  entered it;
- share of the real clock: the stage's median against the real clock's median (context only).

A stage is flagged when two or more measures are red. A measure without enough data says so and
is never red. Every function here is pure: frames in, rows out.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np
import pandas as pd

from pipeline.model.forecast import months_before

MEASURES = ("median_days", "flow_ratio", "queue_trend", "stalled_share", "real_clock_share")
DAYS_PER = {"days": 1.0, "months": 30.4375, "years": 365.25}
NOT_A_NEW_MILESTONE = {"first_public_trace"}  # a copy of an earlier record's date
POPULATION_WORDS = {
    "all": "all new construction",
    "rezoning": "rezoning path only",
    "city_financed": "city-financed only",
}


def to_days(value, unit: str) -> float | None:
    if value is None or pd.isna(value) or unit not in DAYS_PER:
        return None
    return float(value) * DAYS_PER[unit]


def benchmark_days(row: dict | None) -> float | None:
    """A published figure in days: the high end of a range, or its only value."""
    if not row:
        return None
    value = row.get("value_high")
    if value is None or pd.isna(value):
        value = row.get("value_low")
    return to_days(value, row.get("unit"))


def is_red_above(value: float | None, threshold: float) -> bool:
    return value is not None and value > threshold


def is_red_below(value: float | None, threshold: float) -> bool:
    return value is not None and value < threshold


@dataclass(frozen=True)
class Window:
    start: date  # first day
    end: date  # last day: the production data's last day
    queue_then: date

    @classmethod
    def ending(cls, end: date, months: int, queue_months: int) -> Window:
        return cls(
            months_before(end, months) + timedelta(days=1), end, months_before(end, queue_months)
        )


def in_stage_on(spans: pd.DataFrame, day: date) -> pd.Series:
    """Spans begun by `day` and not yet ended on it."""
    d = pd.Timestamp(day)
    return (spans.entered_on <= d) & (spans.exited_on.isna() | (spans.exited_on > d))


def population(spans: pd.DataFrame, name: str) -> pd.DataFrame | None:
    if name == "none":
        return None
    if name == "rezoning":
        return spans[spans.path == "rezoning"]
    if name == "city_financed":
        return spans[spans.channel == "city_financed"]
    return spans


def closed_durations(spans: pd.DataFrame, grades, every_project: bool = False) -> pd.DataFrame:
    """Closed spans behind medians: housing agency projects graded A or B, or, for the land use
    stages (`every_project`), every project, candidates included. Grades judge building
    records (jobs and certificates), not land use dates, and most recent land use reviews
    belong to projects that have not started."""
    closed = spans[~spans.is_open]
    if every_project:
        return closed
    return closed[~closed.is_candidate & closed.grade.isin(grades)]


def new_milestone_after_entry(
    spans: pd.DataFrame, milestones: pd.DataFrame, day: date
) -> pd.Series:
    """For each span, whether its project (or, for a building span, its building or the
    project as a whole) recorded a real milestone after the span began and by `day`."""
    d = pd.Timestamp(day)
    m = milestones[~milestones.is_estimated & ~milestones.milestone.isin(NOT_A_NEW_MILESTONE)]
    m = m[m.occurred_on <= d][["project_id", "building_id", "occurred_on"]]
    keyed = spans.reset_index(names="_span")[["_span", "project_id", "building_id", "entered_on"]]
    joined = keyed.merge(m, on="project_id", suffixes=("", "_m"))
    same_place = (
        joined.building_id.isna() | joined.building_id_m.isna()
        | (joined.building_id == joined.building_id_m)
    )  # fmt: skip
    later = joined.occurred_on > joined.entered_on
    moved = set(joined[same_place & later]._span)
    return pd.Series([i in moved for i in spans.index], index=spans.index)


# ------------------------------------------------------------------------------ measures


def _row(stage, measure, value, unit, status, population_name, basis, **extra) -> dict:
    return {
        "stage": stage,
        "measure": measure,
        "measure_order": MEASURES.index(measure) + 1,
        "value": None if value is None else float(value),
        "unit": unit,
        "status": status,
        "population": POPULATION_WORDS.get(population_name, population_name),
        "basis_count": int(basis),
        "threshold": extra.get("threshold"),
        "red_when": extra.get("red_when"),
        "compared_with": extra.get("compared_with"),
        "benchmark_measure": extra.get("benchmark_measure"),
        "source_url": extra.get("source_url"),
        "note": extra.get("note"),
    }


def stage_measures(
    stage: str,
    settings: dict,
    stage_settings: dict,
    spans: pd.DataFrame,
    milestones: pd.DataFrame,
    benchmarks: dict[str, dict],
    reforms: dict[str, dict],
    window: Window,
) -> list[dict]:
    """The five measures for one stage. `spans` holds every stage, so the real clock is there
    too; each span carries channel, path, is_candidate, grade and homes."""
    grades = settings["median_grades"]
    every_project = bool(stage_settings.get("median_every_project"))
    min_spans = int(stage_settings.get("min_spans", settings["min_spans"]))
    every = spans[spans.stage == stage]
    estimated_note = None
    if stage_settings.get("exclude_estimated"):
        every = every[~every.is_estimated]
        estimated_note = "Estimated dates are left out until enough are observed."
    start, end = pd.Timestamp(window.start), pd.Timestamp(window.end)
    rows = []

    # 1. Median days of spans closed in the window, against the benchmark or reform target.
    closed = closed_durations(every, grades, every_project)
    recent = closed[(closed.exited_on >= start) & (closed.exited_on <= end)]
    bench_key = stage_settings.get("benchmark")
    bench = benchmarks.get(bench_key)
    threshold = benchmark_days(bench)
    compared = f"published benchmark: {bench['value_text']}" if bench else None
    source_url = bench["source_url"] if bench else None
    measured = recent
    reform = reforms.get(stage_settings.get("reform") or "")
    if reform and reform.get("start_date") and reform["applies_to"] == "all":
        since = pd.Timestamp(reform["start_date"])
        after = recent[recent.entered_on >= since]
        if since <= end and len(after) >= int(settings["reform_min_spans"]):
            measured, threshold = after, reform["target_days_resolved"]
            compared = f"reform target: {reform['name']}"
            bench_key, source_url = reform["target_measure"], reform["source_url"]
    if len(measured) < min_spans or threshold is None:
        status, value = "not_measured", None
    else:
        value = float(np.median(measured.days))
        status = "red" if is_red_above(value, threshold) else "clear"
    rows.append(
        _row(stage, "median_days", value, "days", status, "all", len(measured),
             threshold=threshold, red_when="above", compared_with=compared,
             benchmark_measure=bench_key, source_url=source_url,
             note=estimated_note or (
                 "Every project's spans closed in the window, candidates included."
                 if every_project else
                 "Spans of buildings or projects graded A or B, closed in the window."))
    )  # fmt: skip

    # 2. Flow ratio and 3. queue trend, for populations whose entries are seen as they happen.
    flow_name = stage_settings.get("flow_population", "all")
    flowing = population(every, flow_name)
    if flowing is None:
        note = "Not measured: projects enter our data only at their start, after this stage begins."
        for measure, unit in (("flow_ratio", "ratio"), ("queue_trend", "share")):
            rows.append(_row(stage, measure, None, unit, "not_measured", "none", 0, note=note))
    else:
        leaving = flowing[
            ~flowing.is_open & (flowing.exited_on >= start) & (flowing.exited_on <= end)
        ]
        entering = flowing[(flowing.entered_on >= start) & (flowing.entered_on <= end)]
        homes_in, homes_out = entering.homes.sum(), leaving.homes.sum()
        basis = len(leaving) + len(entering)
        threshold = float(settings["flow_ratio_red_below"])
        if basis < min_spans or homes_in <= 0:
            status, value = "not_measured", None
        else:
            value = float(homes_out / homes_in)
            status = "red" if is_red_below(value, threshold) else "clear"
        rows.append(
            _row(stage, "flow_ratio", value, "ratio", status, flow_name, basis,
                 threshold=threshold, red_when="below",
                 compared_with="homes leaving against homes entering in the window",
                 note=estimated_note or "Candidates without a home estimate count as zero homes.")
        )  # fmt: skip
        now = flowing[in_stage_on(flowing, window.end)]
        then = flowing[in_stage_on(flowing, window.queue_then)]
        threshold = float(settings["queue_growth_red_above"])
        if len(now) < min_spans or then.homes.sum() <= 0:
            status, value = "not_measured", None
        else:
            value = float((now.homes.sum() - then.homes.sum()) / then.homes.sum())
            status = "red" if is_red_above(value, threshold) else "clear"
        rows.append(
            _row(stage, "queue_trend", value, "share", status, flow_name, len(now),
                 threshold=threshold, red_when="above",
                 compared_with=f"homes in the stage on {window.queue_then.isoformat()}",
                 note=estimated_note)
        )  # fmt: skip

    # 4. Stalled share: past the stage's 80th percentile with no new milestone since entry.
    stalled_name = stage_settings.get("stalled_population", "all")
    waiting = population(every, stalled_name)
    all_closed = closed_durations(every, grades, every_project)
    threshold = float(settings["stalled_share_red_above"])
    if waiting is None or all_closed.empty:
        rows.append(_row(stage, "stalled_share", None, "share", "not_measured", stalled_name, 0,
                         note="Not measured: no closed spans to set the 80th percentile."))  # fmt: skip
    else:
        p80 = float(np.percentile(all_closed.days, float(settings["stalled_percentile"]) * 100))
        now = waiting[in_stage_on(waiting, window.end)]
        elapsed = (pd.Timestamp(window.end) - now.entered_on).dt.days
        past = elapsed > p80
        moving = new_milestone_after_entry(now, milestones, window.end)
        stalled = past & ~moving
        if len(now) < min_spans:
            status, value = "not_measured", None
        else:
            value = float(stalled.sum() / len(now))
            status = "red" if is_red_above(value, threshold) else "clear"
        rows.append(
            _row(stage, "stalled_share", value, "share", status, stalled_name, len(now),
                 threshold=threshold, red_when="above",
                 compared_with=f"80th percentile of past spans: {round(p80)} days",
                 note=estimated_note)
        )  # fmt: skip

    # 5. Share of the real clock, for context.
    real = closed_durations(spans[spans.stage == "real_clock"], grades)
    if all_closed.empty or real.empty:
        rows.append(_row(stage, "real_clock_share", None, "share", "not_measured", "all", 0,
                         note=estimated_note))  # fmt: skip
    else:
        value = float(np.median(all_closed.days) / np.median(real.days))
        rows.append(
            _row(stage, "real_clock_share", value, "share", "context", "all", len(all_closed),
                 compared_with="median of the real clock, first public record to finished",
                 note="Stages overlap, so the shares do not add up to one.")
        )  # fmt: skip
    return rows


def measures(
    settings: dict,
    spans: pd.DataFrame,
    milestones: pd.DataFrame,
    benchmarks: dict[str, dict],
    reforms: dict[str, dict],
    window: Window,
) -> pd.DataFrame:
    rows = []
    for stage, stage_settings in settings["stages"].items():
        for row in stage_measures(
            stage, settings, stage_settings, spans, milestones, benchmarks, reforms, window
        ):
            rows.append({**row, "stage_order": int(stage_settings["order"])})
    out = pd.DataFrame(rows)
    out["window_start"], out["window_end"] = window.start, window.end
    return out


def flags(measured: pd.DataFrame, settings: dict, window: Window) -> pd.DataFrame:
    """One row per stage: red measures, measured measures, and whether the stage is flagged."""
    need = int(settings["flag_when_red_at_least"])
    rows = []
    for (stage, order), group in measured.groupby(["stage", "stage_order"], sort=False):
        red = int((group.status == "red").sum())
        counted = int(group.status.isin(["red", "clear"]).sum())
        note = None if counted >= need else "Too few measures to flag this stage."
        rows.append(
            {
                "stage": stage, "stage_order": order, "red_count": red,
                "measured_count": counted, "flag_threshold": need, "is_flagged": red >= need,
                "window_start": window.start, "window_end": window.end, "note": note,
            }
        )  # fmt: skip
    return pd.DataFrame(rows).sort_values("stage_order").reset_index(drop=True)


# ----------------------------------------------------------------------- reform scorecard


def resolve_targets(reforms: list[dict], benchmarks: dict[str, dict]) -> dict[str, dict]:
    """Each reform with its target and baseline in days. A saving is taken off the published
    baseline (the permitting target is 480 days less 150)."""
    out = {}
    for r in reforms:
        baseline = benchmarks.get(r.get("baseline_measure") or "")
        baseline_days = benchmark_days(baseline)
        target = r.get("target_days")
        if (target is None or pd.isna(target)) and baseline_days is not None:
            target = baseline_days - float(r["saving_days"])
        out[r["reform_id"]] = {
            **r,
            "target_days_resolved": None if target is None or pd.isna(target) else float(target),
            "baseline_days": baseline_days,
            "baseline_text": baseline["value_text"] if baseline else None,
            "target_text": (benchmarks.get(r["target_measure"]) or {}).get("value_text", ""),
        }
    return out


def reform_scorecard(
    reforms: dict[str, dict],
    settings: dict,
    spans: pd.DataFrame,
    fast_track_districts: set[int],
    window: Window,
    today: date,
) -> pd.DataFrame:
    """One row per reform: its target, the recent median, and its status. A start date in the
    future means not started; no published start date says so; too few spans since the start
    means too early to judge."""
    grades = settings["median_grades"]
    rows = []
    for r in reforms.values():
        stage_settings = settings["stages"].get(r["stage"], {})
        stage = spans[spans.stage == r["stage"]]
        if stage_settings.get("exclude_estimated"):
            stage = stage[~stage.is_estimated]
        if r["applies_to"] == "fast_track_districts":
            stage = stage[stage.community_district.isin(fast_track_districts)]
        elif r["applies_to"] == "publicly_financed":
            stage = stage[stage.channel == "city_financed"]
        closed = closed_durations(stage, grades, bool(stage_settings.get("median_every_project")))
        start, end = pd.Timestamp(window.start), pd.Timestamp(window.end)
        recent = closed[(closed.exited_on >= start) & (closed.exited_on <= end)]
        since = None
        if r.get("start_date"):
            since = closed[
                (closed.entered_on >= pd.Timestamp(r["start_date"]))
                & (closed.exited_on <= pd.Timestamp(today))
            ]
        target = r["target_days_resolved"]
        if not r["is_tracked"]:
            # Our sources cannot tell which projects took this route, so show no median.
            recent, since = closed.iloc[0:0], None
            status = "not_tracked"
        elif not r.get("start_date"):
            status = "no_start_date"
        elif r["start_date"] > today:
            status = "not_started"
        elif len(since) < int(settings["reform_min_spans"]):
            status = "too_early"
        else:
            status = "within_target" if np.median(since.days) <= target else "above_target"
        rows.append(
            {
                "reform_id": r["reform_id"], "name": r["name"], "stage": r["stage"],
                "applies_to": r["applies_to"], "target_days": target,
                "target_text": r["target_text"], "baseline_days": r["baseline_days"],
                "baseline_text": r["baseline_text"], "start_date": r.get("start_date"),
                "start_basis": r["start_basis"], "status": status,
                "recent_median_days": float(np.median(recent.days)) if len(recent) else None,
                "recent_spans": len(recent),
                "since_start_median_days": (
                    float(np.median(since.days)) if since is not None and len(since) else None
                ),
                "since_start_spans": 0 if since is None else len(since),
                "source": r["source"], "source_url": r["source_url"],
                "window_start": window.start, "window_end": window.end, "note": r.get("note"),
            }
        )  # fmt: skip
    return pd.DataFrame(rows)
