"""Compare our totals with the Mayor's Management Report (build plan section 8, decision 7).

Reads `core` only, so it can run before the mart views are refreshed (decision B). The gate is
total starts, new and preserved, for the three most recent complete fiscal years in the newest
report: above 10 percent apart stops the nightly run, 3 to 10 percent warns. Every other
comparison is information for the method page and never stops a run.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta

import psycopg

from pipeline.fiscal import fiscal_year

GATE_INDICATOR = "total_affordable_starts"
GATE_YEARS = 3
WARN_SHARE = 0.03
STOP_SHARE = 0.10
UNKNOWN_CHANNEL_LIMIT = 10.0  # percent of homes started since Fiscal Year 2022 (decision 2)
UNKNOWN_CHANNEL_SINCE = 2022

# indicator -> (our measure, unit). Shares are percents of the same fiscal year's homes.
COMPARED = {
    "total_affordable_starts": ("started", "homes"),
    "new_construction_starts": ("started_new", "homes"),
    "preservation_starts": ("started_preserved", "homes"),
    "total_affordable_completions": ("completed", "homes"),
    "new_construction_share_of_starts": (("started_new", "started"), "percent"),
    "new_construction_share_of_completions": (("completed_new", "completed"), "percent"),
    "extremely_low_income_share_of_starts": (("started_0_30", "started"), "percent"),
    "very_low_income_share_of_starts": (("started_31_50", "started"), "percent"),
}


@dataclass(frozen=True)
class Check:
    indicator: str
    fiscal_year: int | None
    unit: str
    ours: float | None
    official: float | None
    report: str | None
    report_rank: int | None
    is_newest: bool
    source_url: str | None
    difference: float | None
    difference_share: float | None
    status: str
    is_gate: bool
    note: str | None = None


@dataclass(frozen=True)
class ReconcileResult:
    run_at: datetime
    data_through: date | None
    checks: list[Check]

    @property
    def stopped(self) -> list[Check]:
        return [c for c in self.checks if c.status == "stop"]

    @property
    def warned(self) -> list[Check]:
        return [c for c in self.checks if c.status == "warn"]


def status(ours: float | None, official: float | None, *, gate: bool) -> str:
    """pass, warn or stop for the gate; info for everything else.

    Above 10 percent apart stops; from 3 to 10 percent, both included, warns. A gate figure we
    can't compute stops too: a missing total is never treated as a match.
    """
    if not gate:
        return "info"
    if ours is None or not official:
        return "stop"
    share = abs(ours - official) / official
    if share > STOP_SHARE:
        return "stop"
    if share >= WARN_SHARE:
        return "warn"
    return "pass"


def newest(indicators: list[dict]) -> set[tuple[str, int, str]]:
    """(indicator, fiscal year, report) of the newest report for each figure."""
    best: dict[tuple[str, int], dict] = {}
    for row in indicators:
        key = (row["indicator"], row["fiscal_year"])
        current = best.get(key)
        if current is None or (row["report_rank"], row["report"]) > (
            current["report_rank"],
            current["report"],
        ):
            best[key] = row
    return {(r["indicator"], r["fiscal_year"], r["report"]) for r in best.values()}


def is_complete(year: int, data_through: date | None) -> bool:
    """A fiscal year is complete when the data reach its last day."""
    return data_through is not None and fiscal_year(data_through + timedelta(days=1)) > year


def gate_years(indicators: list[dict], data_through: date | None) -> list[int]:
    """The three most recent complete fiscal years of total starts in the newest report."""
    rows = [r for r in indicators if r["indicator"] == GATE_INDICATOR]
    if not rows:
        return []
    top = max(r["report_rank"] for r in rows)
    years = {r["fiscal_year"] for r in rows if r["report_rank"] == top}
    complete = sorted((y for y in years if is_complete(y, data_through)), reverse=True)
    return sorted(complete[:GATE_YEARS])


def _ours(measure, year: int, totals: dict[int, dict]) -> float | None:
    values = totals.get(year)
    if values is None:
        return None
    if isinstance(measure, tuple):
        part, whole = (values.get(m) for m in measure)
        return None if not whole or part is None else round(100.0 * part / whole, 1)
    return values.get(measure)


def checks(
    totals: dict[int, dict],
    indicators: list[dict],
    data_through: date | None,
    unknown_channel_share: float | None,
) -> list[Check]:
    """Every comparison: each official figure we can measure, in every report that gives it."""
    latest = newest(indicators)
    gated = set(gate_years(indicators, data_through))
    out: list[Check] = []
    order = list(COMPARED)
    compared = [r for r in indicators if r["indicator"] in COMPARED]
    for row in sorted(
        compared, key=lambda r: (order.index(r["indicator"]), r["fiscal_year"], r["report"])
    ):
        measure, unit = COMPARED[row["indicator"]]
        year = row["fiscal_year"]
        is_newest = (row["indicator"], year, row["report"]) in latest
        is_gate = is_newest and row["indicator"] == GATE_INDICATOR and year in gated
        ours = _ours(measure, year, totals)
        official = float(row["value"])
        difference = None if ours is None else round(ours - official, 1)
        share = (
            None if difference is None or unit != "homes" or not official
            else round(difference / official, 4)
        )  # fmt: skip
        note = row.get("note")
        if not is_newest:
            note = "Earlier version of a figure a newer report gives."
        elif row["indicator"] == GATE_INDICATOR and not is_gate:
            note = "Outside the three most recent complete fiscal years, so not part of the gate."
        out.append(
            Check(
                indicator=row["indicator"],
                fiscal_year=year,
                unit=unit,
                ours=ours,
                official=official,
                report=row["report"],
                report_rank=row["report_rank"],
                is_newest=is_newest,
                source_url=row["source_url"],
                difference=difference,
                difference_share=share,
                status=status(ours, official, gate=is_gate),
                is_gate=is_gate,
                note=note,
            )
        )
    for year in sorted(gated - {c.fiscal_year for c in out if c.is_gate}):
        out.append(
            Check(GATE_INDICATOR, year, "homes", None, None, None, None, True, None, None, None,
                  "stop", True, "No official figure to compare.")
        )  # fmt: skip
    unknown = None if unknown_channel_share is None else round(100.0 * unknown_channel_share, 1)
    out.append(
        Check(
            indicator="unknown_channel_share",
            fiscal_year=None,
            unit="percent",
            ours=unknown,
            official=None,
            report=None,
            report_rank=None,
            is_newest=True,
            source_url=None,
            difference=None,
            difference_share=None,
            status="warn" if unknown is not None and unknown >= UNKNOWN_CHANNEL_LIMIT else "pass",
            is_gate=False,
            note=(
                f"Share of new construction homes started since Fiscal Year "
                f"{UNKNOWN_CHANNEL_SINCE} with no known channel. Launch needs it under "
                f"{UNKNOWN_CHANNEL_LIMIT:.0f} percent (decision 2)."
            ),
        )
    )
    return out


# ---------------------------------------------------------------------------- database

TOTALS_SQL = """
with started as (
  select core.fiscal_year(start_date) as fiscal_year,
         sum(counted_homes) as started,
         sum(counted_homes) filter (where is_new_construction) as started_new,
         sum(counted_homes) filter (where not is_new_construction) as started_preserved,
         sum(homes_0_30_ami) as started_0_30,
         sum(homes_31_50_ami) as started_31_50
  from core.projects
  where source = 'hpd' and start_date is not null
  group by 1
),
completed as (
  select core.fiscal_year(b.completion_date) as fiscal_year,
         sum(b.counted_homes) as completed,
         sum(b.counted_homes) filter (where p.is_new_construction) as completed_new
  from core.buildings b
  join core.projects p using (project_id)
  where p.source = 'hpd' and b.completion_date is not null
  group by 1
)
select * from started full join completed using (fiscal_year)
"""

UNKNOWN_SQL = """
select coalesce(sum(counted_homes) filter (where channel = 'unknown'), 0)::float
       / nullif(sum(counted_homes), 0)
from core.projects
where source = 'hpd' and is_new_construction and core.fiscal_year(start_date) >= %s
"""


def read_totals(conn: psycopg.Connection) -> dict[int, dict]:
    with conn.cursor() as cur:
        cur.execute(TOTALS_SQL)
        names = [d.name for d in cur.description]
        return {
            row[0]: {n: (None if v is None else float(v)) for n, v in zip(names, row, strict=True)}
            for row in cur.fetchall()
            if row[0] is not None
        }


def read_indicators(conn: psycopg.Connection) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(
            "select fiscal_year, indicator, value, unit, report, source_url, report_rank, note "
            "from core.official_indicators"
        )
        names = [d.name for d in cur.description]
        return [dict(zip(names, row, strict=True)) for row in cur.fetchall()]


COLUMNS = [
    "run_at", "indicator", "fiscal_year", "unit", "ours", "official", "report", "report_rank",
    "is_newest", "source_url", "difference", "difference_share", "status", "is_gate", "note",
]  # fmt: skip


def write(conn: psycopg.Connection, result: ReconcileResult) -> None:
    with conn.cursor() as cur:
        cur.execute("delete from core.reconciliation")
        with cur.copy(f"copy core.reconciliation ({', '.join(COLUMNS)}) from stdin") as copy:
            for c in result.checks:
                copy.write_row(
                    (result.run_at, c.indicator, c.fiscal_year, c.unit, c.ours, c.official,
                     c.report, c.report_rank, c.is_newest, c.source_url, c.difference,
                     c.difference_share, c.status, c.is_gate, c.note)
                )  # fmt: skip


def run(conn: psycopg.Connection) -> ReconcileResult:
    data_through = conn.execute("select core.production_data_through()").fetchone()[0]
    unknown = conn.execute(UNKNOWN_SQL, (UNKNOWN_CHANNEL_SINCE,)).fetchone()[0]
    result = ReconcileResult(
        run_at=conn.execute("select now()").fetchone()[0],
        data_through=data_through,
        checks=checks(read_totals(conn), read_indicators(conn), data_through, unknown),
    )
    write(conn, result)
    conn.commit()
    return result


# ---------------------------------------------------------------------------- report

LABELS = {
    "total_affordable_starts": "Homes started, new and preserved",
    "new_construction_starts": "New construction homes started",
    "preservation_starts": "Preserved homes started",
    "total_affordable_completions": "Homes completed, new and preserved",
    "new_construction_share_of_starts": "New construction share of homes started",
    "new_construction_share_of_completions": "New construction share of homes completed",
    "extremely_low_income_share_of_starts": "Share started for extremely low incomes",
    "very_low_income_share_of_starts": "Share started for very low incomes",
    "unknown_channel_share": "Share with no known channel",
}
STATUS = {"pass": "pass", "warn": "warning", "stop": "stop", "info": "for information"}


def _value(value: float | None, unit: str) -> str:
    if value is None:
        return "none"
    if unit == "percent":
        return f"{value:.1f} percent"
    return f"{value:,.0f}"


def _difference(c: Check) -> str:
    if c.difference is None:
        return ""
    if c.unit == "percent":
        return f"{c.difference:+.1f} points"
    share = "" if c.difference_share is None else f" ({100 * c.difference_share:+.1f} percent)"
    return f"{c.difference:+,.0f}{share}"


def markdown(result: ReconcileResult, run_date: date) -> str:
    through = result.data_through.strftime("%B %-d, %Y") if result.data_through else "unknown"
    gate = [c for c in result.checks if c.is_gate]
    verdict = (
        "Stopped: a gate figure is more than 10 percent from the official one."
        if result.stopped
        else "Passed with a warning: a gate figure is 3 to 10 percent from the official one."
        if any(c.is_gate for c in result.warned)
        else "Passed: every gate figure is within 3 percent of the official one."
    )
    lines = [
        "# Reconciliation",
        "",
        f"Run on {run_date:%B %-d, %Y}. Our figures come from the housing agency's production "
        f"data on New York City Open Data, which covers project starts through {through}. "
        "Official figures come from `seeds/official_indicators.csv`.",
        "",
        f"**{verdict}**",
        "",
        "## Gate: homes started in the three most recent complete fiscal years",
        "",
        "| Fiscal year | Ours | Official | Difference | Result | Report |",
        "|---|---|---|---|---|---|",
    ]
    lines += [
        f"| {c.fiscal_year} | {_value(c.ours, c.unit)} | {_value(c.official, c.unit)} | "
        f"{_difference(c)} | {STATUS[c.status]} | {c.report or ''} |"
        for c in gate
    ]
    lines += [
        "",
        "## Every comparison",
        "",
        "Figures from older reports are shown as earlier versions; only the newest report's "
        "figures are compared for the gate.",
        "",
        "| Measure | Fiscal year | Ours | Official | Difference | Result | Report | Note |",
        "|---|---|---|---|---|---|---|---|",
    ]
    lines += [
        f"| {LABELS.get(c.indicator, c.indicator)} | {c.fiscal_year or ''} | "
        f"{_value(c.ours, c.unit)} | {_value(c.official, c.unit)} | {_difference(c)} | "
        f"{STATUS[c.status]} | {c.report or ''} | {c.note or ''} |"
        for c in result.checks
        if not c.is_gate
    ]
    return "\n".join(lines) + "\n"
