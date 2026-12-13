"""pipeline forecast against the database: the reconcile gate, the tables it writes and the
views it refreshes."""

from datetime import date

import pandas as pd
import pytest
from forecast_world import world

from pipeline import marts
from pipeline.model import forecast_run
from pipeline.sources import seeds

TODAY = date(2026, 12, 10)
DISTRICT_CODES = [
    b * 100 + n for b, top in seeds.DISTRICTS_PER_BOROUGH.items() for n in range(1, top + 1)
]


def _value(v):
    return None if v is None or (not isinstance(v, str) and pd.isna(v)) else v


def load(conn, *, reconciliation="pass"):
    for name, rows in (
        ("counting_rules", seeds.counting_rules_rows()),
        ("targets", seeds.targets_rows()),
        ("published_benchmarks", seeds.published_benchmarks_rows()),
        ("reforms", seeds.reforms_rows()),
        ("districts", seeds.districts_rows(DISTRICT_CODES)),
    ):
        seeds._replace_table(conn, name, rows)
    projects, spans = world()
    for p in projects.to_dict("records"):
        p = {k: _value(v) for k, v in p.items()}
        conn.execute(
            "insert into core.projects (project_id, name, community_district, channel, rule_id, "
            "path, is_new_construction, quality_grade, counted_homes, source, is_candidate, "
            "start_date, visible_on) values (%s, %s, 310, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            (p["project_id"], p["project_id"], p["channel"], p["rule_id"], p["path"],
             p["is_new_construction"], None if p["is_candidate"] else "A",
             None if p["counted_homes"] is None else int(p["counted_homes"]),
             "candidate" if p["is_candidate"] else "hpd", p["is_candidate"], p["start_date"],
             p["visible_on"]),
        )  # fmt: skip
    for s in spans.to_dict("records"):
        exited = _value(s["exited_on"])
        conn.execute(
            "insert into core.stage_spans (project_id, stage, entered_on, exited_on, is_open, "
            "days) values (%s, %s, %s, %s, %s, %s)",
            (s["project_id"], s["stage"], s["entered_on"], exited, exited is None,
             None if exited is None else (exited - s["entered_on"]).days),
        )  # fmt: skip
    conn.execute(
        "insert into raw.dataset_runs (dataset_key, mode, status, source_updated_at) "
        "values ('hpd_production_buildings', 'full', 'success', '2026-09-30 15:00:00-04')"
    )
    if reconciliation:
        conn.execute(
            "insert into core.reconciliation (run_at, indicator, fiscal_year, unit, is_newest, "
            "status, is_gate) values (now(), 'total_affordable_starts', 2026, 'homes', true, "
            "%s, true)",
            (reconciliation,),
        )
    conn.commit()


def rows(conn, sql):
    with conn.cursor() as cur:
        cur.execute(sql)
        names = [d.name for d in cur.description]
        return [dict(zip(names, r, strict=True)) for r in cur.fetchall()]


def test_forecast_refuses_after_a_stopped_reconciliation(conn):
    load(conn, reconciliation="stop")
    with pytest.raises(marts.NotReconciled):
        forecast_run.run(conn, today=TODAY)
    assert conn.execute("select count(*) from core.forecast").fetchone()[0] == 0


def test_forecast_refuses_before_any_reconciliation(conn):
    load(conn, reconciliation=None)
    with pytest.raises(marts.NotReconciled):
        forecast_run.run(conn, today=TODAY)


def test_forecast_writes_its_tables_and_refreshes_one_row_per_grain(conn):
    load(conn)
    result, data = forecast_run.run(conn, today=TODAY)
    assert data.as_of == date(2026, 6, 30)

    live = rows(conn, "select * from mart.forecast order by channel, fiscal_year")
    assert len(live) == 30 == len({(r["scenario"], r["fiscal_year"], r["channel"]) for r in live})
    assert {r["fiscal_year"] for r in live} == set(range(2027, 2037))
    assert {r["scenario"] for r in live} == {"as_is"}
    for r in live:
        assert r["p10"] <= r["p50"] <= r["p90"]
        assert r["cumulative_p10"] <= r["cumulative_p50"] <= r["cumulative_p90"]
        assert r["as_of"] == date(2026, 6, 30) and r["runs"] == 2000
    every = next(r for r in live if r["channel"] == "all")
    assert every["rule_ids"] == [
        "city_financed_new", "inclusionary_housing", "office_conversion_467m",
        "tax_incentive_421a_485x",
    ]  # fmt: skip
    assert every["lowest_confidence"] is not None

    back = {
        (r["channel"], r["fiscal_year"]): r
        for r in rows(conn, "select * from mart.forecast_backtest")
    }
    assert len(back) == 6
    assert {r["as_of"] for r in back.values()} == {date(2024, 6, 30)}
    assert back[("city_financed", 2025)]["actual_homes"] == 120  # later-1
    assert back[("required_share", 2025)]["actual_homes"] == 40
    assert back[("all", 2026)]["actual_homes"] == 30
    assert all(r["is_within_band"] is not None for r in back.values())

    measures = rows(conn, "select stage, measure from mart.bottleneck_measures")
    assert len(measures) == 30 == len({(r["stage"], r["measure"]) for r in measures})
    flags = rows(conn, "select * from mart.bottleneck_flags order by stage_order")
    assert [f["stage"] for f in flags][:2] == ["precertification", "land_use_review"]
    assert len(flags) == 6
    scorecard = {r["reform_id"]: r for r in rows(conn, "select * from mart.reform_scorecard")}
    assert len(scorecard) == 5
    assert scorecard["fast_track_review"]["status"] == "not_started"
    assert scorecard["permitting_five_months_shorter"]["target_days"] == 330

    # A rerun gives the same numbers (seeded) and replaces rather than appends.
    forecast_run.run(conn, today=TODAY)
    again = rows(conn, "select * from mart.forecast order by channel, fiscal_year")
    numbers = ["p10", "p50", "p90", "cumulative_p50", "pipeline_p50", "arrivals_p50"]
    assert [[r[k] for k in numbers] for r in again] == [[r[k] for k in numbers] for r in live]
    assert conn.execute("select count(*) from core.forecast").fetchone()[0] == 36


def test_clean_keeps_the_run_time_and_dates():
    """The run time keeps its time of day; plain timestamps stay calendar dates."""
    from datetime import UTC, datetime

    moment = pd.Timestamp(datetime(2026, 12, 13, 16, 45, tzinfo=UTC))
    assert forecast_run._clean(moment) == datetime(2026, 12, 13, 16, 45, tzinfo=UTC)
    assert forecast_run._clean(pd.Timestamp("2026-06-30")) == date(2026, 6, 30)
