"""Reconciliation against the Mayor's Management Report (decision 7)."""

from datetime import date

import pytest

from pipeline import marts
from pipeline.model import reconcile
from pipeline.sources.seeds import report_rank

MMR_2026 = "Mayor's Management Report Fiscal Year 2026"
PRELIMINARY_2027 = "Preliminary Mayor's Management Report Fiscal Year 2027"
ANNOUNCEMENT = "Fiscal Year 2024 production announcement (July 2024)"


def test_report_rank_puts_the_newest_edition_first():
    assert report_rank(MMR_2026) == 20261
    assert report_rank(PRELIMINARY_2027) == 20270
    assert report_rank("Mayor's Management Report Fiscal Year 2027") == 20271
    assert report_rank(ANNOUNCEMENT) == 0
    assert report_rank(ANNOUNCEMENT) < report_rank(MMR_2026) < report_rank(PRELIMINARY_2027)


def row(indicator, year, value, report=MMR_2026, note=None):
    return {"indicator": indicator, "fiscal_year": year, "value": value, "unit": "homes",
            "report": report, "source_url": "https://example.org", "note": note,
            "report_rank": report_rank(report)}  # fmt: skip


def test_newest_report_is_chosen_for_each_figure():
    rows = [
        row("new_construction_starts", 2024, 14706, ANNOUNCEMENT),
        row("new_construction_starts", 2024, 15900, MMR_2026),
        row("new_construction_starts", 2025, 13710, ANNOUNCEMENT),
    ]
    assert reconcile.newest(rows) == {
        ("new_construction_starts", 2024, MMR_2026),
        ("new_construction_starts", 2025, ANNOUNCEMENT),
    }


@pytest.mark.parametrize(
    ("ours", "expected"),
    [(1000, "pass"), (1029.9, "pass"), (1030, "warn"), (970, "warn"), (1100, "warn"),
     (1100.1, "stop"), (899, "stop"), (None, "stop")],
)  # fmt: skip
def test_gate_passes_under_3_percent_warns_to_10_and_stops_above(ours, expected):
    assert reconcile.status(ours, 1000, gate=True) == expected
    assert reconcile.status(ours, 1000, gate=False) == "info"


TOTALS = [row("total_affordable_starts", y, 1000) for y in range(2022, 2027)]


def test_only_the_three_most_recent_complete_fiscal_years_gate():
    assert reconcile.gate_years(TOTALS, date(2026, 6, 30)) == [2024, 2025, 2026]
    # Fiscal Year 2026 isn't complete when the data stop in March 2026.
    assert reconcile.gate_years(TOTALS, date(2026, 3, 31)) == [2023, 2024, 2025]
    assert reconcile.gate_years(TOTALS, None) == []


def totals(**by_year):
    return {year: {"started": value} for year, value in by_year.items()}


def test_checks_gate_the_newest_figures_and_keep_older_versions_as_information():
    rows = [*TOTALS, row("total_affordable_starts", 2025, 900, ANNOUNCEMENT)]
    ours = {y: {"started": 1000} for y in range(2022, 2027)}
    result = reconcile.checks(ours, rows, date(2026, 6, 30), unknown_channel_share=0.0)
    gate = sorted(c.fiscal_year for c in result if c.is_gate)
    assert gate == [2024, 2025, 2026]
    assert all(c.status == "pass" for c in result if c.is_gate)
    older = next(c for c in result if c.report == ANNOUNCEMENT)
    assert (older.is_newest, older.is_gate, older.status) == (False, False, "info")
    unknown = next(c for c in result if c.indicator == "unknown_channel_share")
    assert (unknown.ours, unknown.status) == (0.0, "pass")


def test_a_gate_year_far_off_stops_and_a_missing_total_stops():
    ours = {y: {"started": 1000} for y in range(2022, 2027)}
    ours[2025] = {"started": 850}
    result = reconcile.ReconcileResult(
        run_at=None,
        data_through=date(2026, 6, 30),
        checks=reconcile.checks(ours, TOTALS, date(2026, 6, 30), 0.0),
    )
    assert [c.fiscal_year for c in result.stopped] == [2025]
    del ours[2026]
    missing = reconcile.checks(ours, TOTALS, date(2026, 6, 30), 0.0)
    assert {c.fiscal_year for c in missing if c.status == "stop"} == {2025, 2026}


def test_shares_compare_in_percentage_points():
    rows = [{**row("new_construction_share_of_starts", 2026, 49), "unit": "percent"}]
    ours = {2026: {"started": 26913, "started_new": 13121}}
    (share, _unknown) = reconcile.checks(ours, rows, date(2026, 6, 30), 0.0)
    assert (share.ours, share.difference, share.difference_share) == (48.8, -0.2, None)


def _project(conn, project_id, homes, start, *, new=True, rule="city_financed_new"):
    conn.execute(
        "insert into core.projects (project_id, channel, rule_id, path, is_new_construction, "
        "counted_homes, start_date, source) values (%s, 'city_financed', %s, 'as_of_right', "
        "%s, %s, %s, 'hpd')",
        (project_id, rule, new, homes, start),
    )


def test_reconcile_counts_new_preserved_and_down_payment_assistance_homes(conn):
    from pipeline.sources import seeds

    seeds._replace_table(conn, "counting_rules", seeds.counting_rules_rows())
    _project(conn, "hpd-1", 1000, date(2023, 9, 1))  # Fiscal Year 2024
    _project(conn, "hpd-2", 980, date(2024, 9, 1))  # Fiscal Year 2025: 2 percent under
    _project(conn, "hpd-3", 600, date(2025, 10, 1))  # Fiscal Year 2026 ...
    _project(conn, "hpd-4", 1, date(2026, 1, 1), rule="down_payment_assistance")
    _project(conn, "hpd-5", 399, date(2026, 6, 15), new=False, rule=None)  # preserved
    conn.execute("delete from core.official_indicators")
    for year in (2024, 2025, 2026):
        conn.execute(
            "insert into core.official_indicators (fiscal_year, indicator, value, unit, report, "
            "source_url, report_rank) values (%s, 'total_affordable_starts', 1000, 'homes', %s, "
            "'https://example.org', %s)",
            (year, MMR_2026, report_rank(MMR_2026)),
        )
    conn.commit()
    result = reconcile.run(conn)
    assert result.data_through == date(2026, 6, 30)  # end of the quarter of the latest start
    gate = {c.fiscal_year: (c.ours, c.status) for c in result.checks if c.is_gate}
    assert gate == {2024: (1000, "pass"), 2025: (980, "pass"), 2026: (1000, "pass")}
    assert not result.stopped
    stored = conn.execute("select count(*) from core.reconciliation").fetchone()[0]
    assert stored == len(result.checks)


def test_marts_refuse_without_a_passing_reconciliation(conn):
    with pytest.raises(marts.NotReconciled, match="run `pipeline reconcile` first"):
        marts.check_reconciled(conn)
    conn.execute(
        "insert into core.reconciliation (run_at, indicator, fiscal_year, unit, is_newest, "
        "status, is_gate) values (now(), 'total_affordable_starts', 2026, 'homes', true, "
        "'stop', true)"
    )
    with pytest.raises(marts.NotReconciled, match="stopped"):
        marts.check_reconciled(conn)
    conn.execute("update core.reconciliation set status = 'pass'")
    marts.check_reconciled(conn)
