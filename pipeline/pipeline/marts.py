"""Refresh the mart views the web app reads, after reconciliation passes (decision B)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import psycopg

# Dependency order: later views read earlier ones.
VIEWS = (
    "mart.meta",
    "mart.scoreboard_fy",
    "mart.ramp",
    "mart.progress_to_date",
    "mart.stage_benchmarks",
    "mart.benchmark_comparison",
    "mart.pipeline_now",
    "mart.district_progress",
    "mart.project_timeline",
    "mart.quarterly_activity",
    "mart.fuel",
    "mart.permits_quarterly",
    "mart.homes_mix",
    "mart.reconciliation",
)


class NotReconciled(RuntimeError):
    """The mart views are never refreshed with numbers that failed reconciliation."""


def check_reconciled(conn: psycopg.Connection) -> None:
    total, stopped = conn.execute(
        "select count(*), count(*) filter (where status = 'stop') from core.reconciliation"
    ).fetchone()
    if total == 0:
        raise NotReconciled("no reconciliation on record; run `pipeline reconcile` first")
    if stopped:
        raise NotReconciled(
            f"the last reconciliation stopped on {stopped} figure(s); "
            "see pipeline/reports/reconcile.md"
        )


def refresh(conn: psycopg.Connection) -> None:
    """Refresh every view in one transaction, so readers see all of a run or none of it."""
    with conn.cursor() as cur:
        for view in VIEWS:
            cur.execute(f"refresh materialized view {view}")
    conn.commit()


@dataclass(frozen=True)
class MartsSummary:
    progress: dict
    scoreboard: list[dict]
    ramp: list[dict]
    pipeline: list[dict]
    districts: list[dict]
    unplaced: dict
    fuel: list[dict]
    sizes: dict[str, int]


def _rows(conn: psycopg.Connection, sql: str) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(sql)
        names = [d.name for d in cur.description]
        return [dict(zip(names, row, strict=True)) for row in cur.fetchall()]


def summary(conn: psycopg.Connection) -> MartsSummary:
    return MartsSummary(
        progress=_rows(conn, "select * from mart.progress_to_date")[0],
        scoreboard=_rows(
            conn,
            "select fiscal_year, "
            "coalesce(sum(started_homes) filter (where counts = 'yes' and channel = 'city_financed'), 0) "
            "  as city_financed, "
            "coalesce(sum(started_homes) filter (where counts = 'yes' and channel = 'required_share'), 0) "
            "  as required_share, "
            "coalesce(sum(started_homes) filter (where counts = 'yes'), 0) as counted, "
            "coalesce(sum(started_homes) filter (where counts = 'city_counts_no_new_home'), 0) "
            "  as down_payment_assistance, "
            "coalesce(sum(started_homes) filter (where rule_id = 'preservation'), 0) as preserved, "
            "sum(started_homes) as all_started, "
            "sum(completed_homes_agency) as completed_agency "
            "from mart.scoreboard_fy group by 1 order by 1",
        ),
        ramp=_rows(conn, "select * from mart.ramp order by fiscal_year"),
        pipeline=_rows(
            conn, "select * from mart.pipeline_now where channel = 'all' order by stage_order"
        ),
        districts=_rows(
            conn,
            "select * from mart.district_progress "
            "order by started_homes_last_five_years desc, community_district limit 10",
        ),
        unplaced=_rows(
            conn,
            "select count(*) as projects, coalesce(sum(p.counted_homes), 0) as homes "
            "from core.projects p join core.counting_rules r using (rule_id) "
            "where p.source = 'hpd' and r.counts = 'yes' and p.start_date is not null "
            "and not exists (select 1 from core.districts d "
            "                where d.community_district = p.community_district)",
        )[0],
        fuel=_rows(conn, "select * from mart.fuel order by fiscal_year desc limit 6"),
        sizes={view: conn.execute(f"select count(*) from {view}").fetchone()[0] for view in VIEWS},
    )


def run(conn: psycopg.Connection) -> MartsSummary:
    check_reconciled(conn)
    refresh(conn)
    return summary(conn)


# ---------------------------------------------------------------------------- report


def _n(value) -> str:
    return "none" if value is None else f"{value:,.0f}"


def _day(value: date | None) -> str:
    return "unknown" if value is None else value.strftime("%B %-d, %Y")


def markdown(s: MartsSummary, run_date: date) -> str:
    p = s.progress
    source = (
        f"Housing agency production data on New York City Open Data, covering starts through "
        f"{_day(p['data_through'])} (published {_day(p['data_published_on'])})"
    )
    if p["status"] == "awaiting_data":
        headline = (
            f"Awaiting data. The production data reaches {_day(p['data_through'])}, before the "
            f"pledge began on {_day(p['pledge_first_day'])}, so no starts in the pledge period are "
            f"published yet. Expected to date and the gap appear once the data cover part of "
            f"Fiscal Year {p['baseline_fiscal_year'] + 1}."
        )
    else:
        headline = (
            f"{_n(p['started_homes'])} homes started of {_n(p['goal_homes'])}; expected to date "
            f"{_n(p['expected_to_date'])}; gap {_n(p['gap_homes'])} homes."
        )
    lines = [
        "# Scoreboard views",
        "",
        f"Refreshed on {run_date:%B %-d, %Y}. Source: {source}.",
        "",
        "## Headline",
        "",
        headline,
        "",
        "| Measure | Homes |",
        "|---|---|",
        f"| Started since {_day(p['pledge_first_day'])}, rules that count | "
        f"{_n(p['started_homes'])} |",
        f"| of which best guesses (rules below high confidence) | "
        f"{_n(p['started_best_guess_homes'])} |",
        f"| Finished | {_n(p['finished_homes'])} |",
        f"| Occupied (estimated {_n(p['occupied_estimated_homes'])}) | {_n(p['occupied_homes'])} |",
        f"| Expected to date | {_n(p['expected_to_date'])} |",
        f"| Deeply affordable, range | {_n(p['deeply_affordable_low'])} to "
        f"{_n(p['deeply_affordable_high'])} of {_n(p['deeply_affordable_goal'])} |",
        f"| Down payment assistance (the city's own count would add) | "
        f"{_n(p['down_payment_assistance_homes'])} |",
        f"| Preserved (separate goal of {_n(p['preserved_goal'])}) | {_n(p['preserved_homes'])} |",
        f"| Baseline: Fiscal Year {p['baseline_fiscal_year']}, rules that count | "
        f"{_n(p['baseline_started_homes'])} |",
        f"| Baseline: Fiscal Year {p['baseline_fiscal_year']}, the city's own count | "
        f"{_n(p['baseline_city_count_homes'])} |",
        f"| Formerly homeless, latest report (Fiscal Year "
        f"{p['formerly_homeless_latest_fiscal_year']}) | "
        f"{_n(p['formerly_homeless_latest_homes'])} |",
        "",
        "## Homes started by fiscal year",
        "",
        "Rules that count toward the pledge, by channel; down payment assistance and preserved "
        "homes shown apart. The last two columns match the Mayor's Management Report totals.",
        "",
        "| Fiscal year | City-financed | Required share | Counted | Down payment assistance | "
        "Preserved | All started | Completed (agency date) |",
        "|---|---|---|---|---|---|---|---|",
    ]
    lines += [
        f"| {r['fiscal_year']} | {_n(r['city_financed'])} | {_n(r['required_share'])} | "
        f"{_n(r['counted'])} | {_n(r['down_payment_assistance'])} | {_n(r['preserved'])} | "
        f"{_n(r['all_started'])} | {_n(r['completed_agency'])} |"
        for r in s.scoreboard
        if r["fiscal_year"] >= 2020
    ]
    lines += [
        "",
        "## Ramp",
        "",
        "| Fiscal year | Target | Kind | Cumulative target | Data coverage | Started |",
        "|---|---|---|---|---|---|",
    ]
    lines += [
        f"| {r['fiscal_year']} | {_n(r['target_homes'])} | {r['target_kind']} | "
        f"{_n(r['cumulative_target'])} | {r['data_coverage']} | {_n(r['started_homes'])} |"
        for r in s.ramp
    ]
    lines += [
        "",
        "## Pipeline now",
        "",
        "Open stage spans on the refresh date, new construction only. Starts are known only "
        f"through {_day(p['data_through'])}; certificates and land use records are current.",
        "",
        "| Stage | Projects | Buildings | Homes | Estimated homes | Median days in stage | "
        "Homes past the 80th percentile |",
        "|---|---|---|---|---|---|---|",
    ]
    lines += [
        f"| {r['stage']}{' (overlaps)' if r['overlaps_other_stages'] else ''} | "
        f"{_n(r['projects'])} | {_n(r['buildings'])} | {_n(r['homes'])} | "
        f"{_n(r['estimated_homes'])} | {_n(r['median_days_in_stage'])} | "
        f"{_n(r['homes_past_80th_percentile'])} |"
        for r in s.pipeline
    ]
    window = (
        f"Fiscal Years {s.districts[0]['last_five_first_fiscal_year']} to "
        f"{s.districts[0]['last_five_last_fiscal_year']}"
        if s.districts
        else "the last five fiscal years"
    )
    lines += [
        "",
        "## Districts with the most homes started",
        "",
        f"Homes started in {window} under rules that count. "
        f"{_n(s.unplaced['homes'])} such homes in {_n(s.unplaced['projects'])} projects "
        "have no community district on file and appear in no district.",
        "",
        "| District | Fast Track | Started | Under construction now | Candidate homes in review |",
        "|---|---|---|---|---|",
    ]
    lines += [
        f"| {r['name']} | {'yes' if r['fast_track'] else 'no'} | "
        f"{_n(r['started_homes_last_five_years'])} | {_n(r['homes_under_construction'])} | "
        f"{_n(r['candidate_homes_in_review'])} |"
        for r in s.districts
    ]
    lines += [
        "",
        "## Fuel: citywide residential new building jobs",
        "",
        "| Fiscal year | Jobs filed | Homes filed | Jobs permitted | Homes permitted |",
        "|---|---|---|---|---|",
    ]
    lines += [
        f"| {r['fiscal_year']}{' (to date)' if r['is_current_year'] else ''} | "
        f"{_n(r['jobs_filed'])} | {_n(r['homes_filed'])} | {_n(r['jobs_permitted'])} | "
        f"{_n(r['homes_permitted'])} |"
        for r in s.fuel
    ]
    lines += ["", "## Rows in each view", "", "| View | Rows |", "|---|---|"]
    lines += [f"| `{view}` | {_n(n)} |" for view, n in s.sizes.items()]
    return "\n".join(lines) + "\n"
