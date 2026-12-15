"""The mart views the web app reads, built from a small made-up `core`."""

from datetime import date, timedelta

import pytest

from pipeline import marts
from pipeline.sources import seeds

DISTRICT_CODES = [
    b * 100 + n for b, top in seeds.DISTRICTS_PER_BOROUGH.items() for n in range(1, top + 1)
]


def project(conn, project_id, homes, start, *, rule="city_financed_new", channel="city_financed",
            new=True, district=None, candidate=False, bands=(None, None, None), grade="A"):  # fmt: skip
    conn.execute(
        "insert into core.projects (project_id, name, community_district, channel, rule_id, path, "
        "is_new_construction, quality_grade, counted_homes, homes_0_30_ami, homes_31_50_ami, "
        "homes_51_80_ami, source, is_candidate, start_date, homes_are_estimated) values "
        "(%s, %s, %s, %s, %s, 'as_of_right', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (project_id, f"Project {project_id}", district, channel, rule, new, grade, homes, *bands,
         "candidate" if candidate else "hpd", candidate, start, candidate),
    )  # fmt: skip


def building(conn, project_id, homes, *, completed=None, grade="A", new=True):
    building_id = f"{project_id}-1"
    conn.execute(
        "insert into core.buildings (building_id, project_id, counted_homes, completion_date, "
        "is_new_construction, quality_grade, address) values (%s, %s, %s, %s, %s, %s, %s)",
        (building_id, project_id, homes, completed, new, grade, f"{project_id} Main Street"),
    )
    return building_id


def milestone(conn, project_id, building_id, name, when, *, estimated=False, dataset=None):
    conn.execute(
        "insert into core.milestones (project_id, building_id, milestone, occurred_on, "
        "dataset_key, record_key, is_estimated) values (%s, %s, %s, %s, %s, %s, %s)",
        (project_id, building_id, name, when, dataset, "row-1" if dataset else None, estimated),
    )


def span(conn, project_id, building_id, stage, entered, exited=None):
    conn.execute(
        "insert into core.stage_spans (project_id, building_id, stage, entered_on, exited_on, "
        "is_open, days) values (%s, %s, %s, %s, %s, %s, %s)",
        (project_id, building_id, stage, entered, exited, exited is None,
         None if exited is None else (exited - entered).days),
    )  # fmt: skip


def production_updated(conn, when: date):
    conn.execute(
        "insert into raw.dataset_runs (dataset_key, mode, status, source_updated_at) "
        "values ('hpd_production_buildings', 'full', 'success', %s)",
        (f"{when.isoformat()} 15:00:00-05",),
    )


def base(conn):
    """Seeds and a Fiscal Year 2026 that ends before the pledge begins."""
    seeds._replace_table(conn, "counting_rules", seeds.counting_rules_rows())
    seeds._replace_table(conn, "targets", seeds.targets_rows())
    seeds._replace_table(conn, "official_indicators", seeds.official_indicators_rows())
    seeds._replace_table(conn, "districts", seeds.districts_rows(DISTRICT_CODES))
    seeds._replace_table(conn, "source_catalog", seeds.source_catalog_rows())
    production_updated(conn, date(2026, 9, 30))

    project(conn, "hpd-1", 100, date(2025, 10, 1), district=310, bands=(20, 30, 40))
    b1 = building(conn, "hpd-1", 100, completed=date(2026, 8, 1))
    milestone(conn, "hpd-1", b1, "started", date(2025, 10, 1), dataset="hpd_production_buildings")
    milestone(conn, "hpd-1", b1, "nb_filed", date(2024, 3, 1), dataset="dob_now_filings")
    span(conn, "hpd-1", b1, "construction", date(2025, 10, 1))
    project(conn, "hpd-2", 50, date(2026, 6, 15), rule="tax_incentive_421a_485x",
            channel="required_share", district=101)  # fmt: skip
    building(conn, "hpd-2", 50)
    project(conn, "hpd-3", 1, date(2026, 1, 15), rule="down_payment_assistance", district=310)
    b3 = building(conn, "hpd-3", 1)
    span(conn, "hpd-3", b3, "construction", date(2026, 1, 15))
    project(conn, "hpd-4", 200, date(2026, 2, 1), rule=None, new=False, district=310)
    b4 = building(conn, "hpd-4", 200, new=False)
    milestone(conn, "hpd-4", b4, "started", date(2026, 2, 1))
    project(conn, "zap-1", 80, None, candidate=True, district=310, grade=None)
    span(conn, "zap-1", None, "precertification", date(2025, 1, 10))
    # Closed construction spans from 2015 set the 80th percentile at 420 days.
    for i, days in enumerate((100, 200, 300, 400, 500)):
        pid = f"hpd-old-{i}"
        project(conn, pid, 10, date(2015, 1, 1))
        span(conn, pid, building(conn, pid, 10), "construction", date(2015, 1, 1),
             date(2015, 1, 1) + timedelta(days=days))  # fmt: skip


def refresh(conn):
    conn.commit()
    marts.refresh(conn)


def one(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        names = [d.name for d in cur.description]
        rows = [dict(zip(names, r, strict=True)) for r in cur.fetchall()]
    assert len(rows) == 1, rows
    return rows[0]


def test_data_through_is_the_quarter_end_of_the_latest_start_capped_at_the_update(conn):
    base(conn)
    assert conn.execute("select core.production_data_through()").fetchone()[0] == date(2026, 6, 30)
    conn.execute("delete from raw.dataset_runs")
    production_updated(conn, date(2026, 5, 20))  # published before the quarter ended
    assert conn.execute("select core.production_data_through()").fetchone()[0] == date(2026, 5, 20)


def test_scoreboard_adds_up_by_fiscal_year_channel_and_rule(conn):
    base(conn)
    refresh(conn)
    rows = {
        r[0]: r[1:]
        for r in conn.execute(
            "select rule_id, channel, counts, confidence, started_homes, deeply_affordable_low, "
            "deeply_affordable_high from mart.scoreboard_fy where fiscal_year = 2026"
        ).fetchall()
    }
    assert rows == {
        "city_financed_new": ("city_financed", "yes", "high", 100, 50, 90),
        "tax_incentive_421a_485x": ("required_share", "yes", "medium_high", 50, 0, 0),
        "down_payment_assistance": ("city_financed", "city_counts_no_new_home", "high", 1, 0, 0),
        "preservation": ("city_financed", "no", "high", 200, 0, 0),
    }
    # The context line counts homes the agency completed, whenever they started.
    completed = conn.execute(
        "select completed_homes_agency, finished_homes, is_pledge_year from mart.scoreboard_fy "
        "where fiscal_year = 2027 and rule_id = 'city_financed_new'"
    ).fetchone()
    assert completed == (100, 0, True)


def test_finished_and_occupied_count_only_homes_started_since_the_pledge_began(conn):
    base(conn)
    milestone(conn, "hpd-1", "hpd-1-1", "finished", date(2026, 8, 1))  # started before
    project(conn, "hpd-5", 60, date(2026, 7, 20))
    b5 = building(conn, "hpd-5", 60)
    milestone(conn, "hpd-5", b5, "finished", date(2026, 11, 1))
    milestone(conn, "hpd-5", b5, "occupied", date(2027, 5, 30), estimated=True)
    refresh(conn)
    row = conn.execute(
        "select sum(finished_homes), sum(occupied_homes), sum(occupied_estimated_homes) "
        "from mart.scoreboard_fy where fiscal_year = 2027"
    ).fetchone()
    assert row == (60, 60, 60)


def test_headline_awaits_data_until_the_production_data_reach_the_pledge(conn):
    base(conn)
    refresh(conn)
    p = one(conn, "select * from mart.progress_to_date")
    assert p["status"] == "awaiting_data"
    assert (p["data_through"], p["data_published_on"]) == (date(2026, 6, 30), date(2026, 9, 30))
    assert (p["expected_to_date"], p["gap_homes"], p["started_homes"]) == (None, None, 0)
    assert (p["baseline_fiscal_year"], p["baseline_started_homes"]) == (2026, 150)
    assert p["baseline_city_count_homes"] == 151  # adds down payment assistance
    assert (p["goal_homes"], p["deeply_affordable_goal"], p["preserved_goal"]) == (
        200_000, 90_000, 200_000,
    )  # fmt: skip
    assert p["formerly_homeless_homes"] is None  # no report covers Fiscal Year 2027 yet
    assert (p["formerly_homeless_latest_fiscal_year"], p["formerly_homeless_latest_homes"]) == (
        2026, 4742,
    )  # fmt: skip
    assert (p["rule_ids"], p["lowest_confidence"]) == ([], None)
    assert p["unknown_channel_share"] == 0
    ramp = conn.execute("select data_coverage, started_homes from mart.ramp").fetchall()
    assert len(ramp) == 10 and set(ramp) == {("none", None)}


def test_expected_to_date_is_measured_at_the_end_of_the_data(conn):
    base(conn)
    conn.execute("delete from raw.dataset_runs")
    production_updated(conn, date(2027, 1, 15))
    project(conn, "hpd-5", 60, date(2026, 12, 20))  # data now run through December 31, 2026
    project(conn, "hpd-6", 40, date(2026, 11, 1), rule="tax_incentive_421a_485x",
            channel="required_share")  # fmt: skip
    project(conn, "hpd-7", 1, date(2026, 9, 1), rule="down_payment_assistance")
    project(conn, "hpd-8", 300, date(2026, 8, 1), rule=None, new=False)
    refresh(conn)
    p = one(conn, "select * from mart.progress_to_date")
    assert (p["status"], p["data_through"]) == ("measuring", date(2026, 12, 31))
    assert p["expected_to_date"] == 7058  # 14,000 times 184 of 365 days
    assert (p["started_homes"], p["gap_homes"]) == (100, 100 - 7058)
    assert (p["started_high_confidence_homes"], p["started_best_guess_homes"]) == (60, 40)
    assert (p["rule_ids"], p["lowest_confidence"]) == (
        ["city_financed_new", "tax_incentive_421a_485x"], "medium_high",
    )  # fmt: skip
    assert (p["down_payment_assistance_homes"], p["preserved_homes"]) == (1, 300)
    first = one(conn, "select * from mart.ramp where fiscal_year = 2027")
    assert (first["data_coverage"], first["started_homes"], first["city_financed_target"]) == (
        "partial", 100, 8000,
    )  # fmt: skip


def test_pipeline_now_counts_open_new_construction_spans_with_candidates(conn):
    base(conn)
    refresh(conn)
    rows = {
        (r["stage"], r["channel"]): r
        for r in (
            dict(zip(("stage", "channel", "homes", "estimated", "past", "order", "overlaps"), r,
                     strict=True))
            for r in conn.execute(
                "select stage, channel, homes, estimated_homes, homes_past_80th_percentile, "
                "stage_order, overlaps_other_stages from mart.pipeline_now"
            ).fetchall()
        )
    }  # fmt: skip
    assert len(rows) == 18  # six stages by city-financed, required share and all
    construction = rows[("construction", "all")]
    # Down payment assistance is left out; the 2015 spans are closed.
    assert (construction["homes"], construction["past"]) == (100, 100)
    precertification = rows[("precertification", "all")]
    assert (precertification["homes"], precertification["estimated"]) == (80, 80)
    assert rows[("permitting", "all")]["overlaps"] and rows[("permitting", "all")]["homes"] == 0
    assert [s for s, c in sorted(rows, key=lambda k: rows[k]["order"]) if c == "all"] == [
        "precertification", "land_use_review", "predevelopment", "permitting", "construction",
        "lease_up",
    ]  # fmt: skip


def test_every_district_appears_with_its_homes(conn):
    base(conn)
    refresh(conn)
    rows = {
        r[0]: r[1:]
        for r in conn.execute(
            "select community_district, fast_track, started_homes_last_five_years, "
            "last_five_first_fiscal_year, last_five_last_fiscal_year, homes_under_construction, "
            "candidate_homes_in_review, lowest_confidence from mart.district_progress"
        ).fetchall()
    }
    assert len(rows) == 59
    assert rows[310] == (True, 100, 2022, 2026, 100, 80, "high")
    assert rows[101] == (False, 50, 2022, 2026, 0, 0, "medium_high")
    assert rows[501] == (False, 0, 2022, 2026, 0, 0, None)


def test_timeline_lists_new_construction_items_with_source_links(conn):
    base(conn)
    refresh(conn)
    projects = {r[0] for r in conn.execute("select project_id from mart.project_timeline")}
    assert "hpd-1" in projects and "zap-1" in projects
    assert not projects & {"hpd-3", "hpd-4"}  # down payment assistance and preservation
    filed = one(
        conn,
        "select kind, starts_on, source_url, confidence, address from mart.project_timeline "
        "where project_id = 'hpd-1' and item = 'nb_filed'",
    )
    assert filed == {
        "kind": "milestone",
        "starts_on": date(2024, 3, 1),
        "source_url": "https://data.cityofnewyork.us/d/w9ak-ipjd",
        "confidence": "high",
        "address": "hpd-1 Main Street",
    }
    stage = one(
        conn,
        "select kind, is_open from mart.project_timeline "
        "where project_id = 'hpd-1' and item = 'construction'",
    )
    assert stage == {"kind": "stage", "is_open": True}


def test_fuel_counts_each_residential_job_once(conn):
    base(conn)
    jobs = [
        # One job in two sources: earliest dates, the Housing Database's homes.
        ("100", "dob_now_filings", "a", date(2025, 8, 1), date(2026, 1, 10), False, 10),
        ("100", "housing_database", "b", date(2025, 7, 20), None, False, 12),
        ("200", "dob_legacy_filings", "c", date(2025, 9, 1), None, True, 40),  # withdrawn
        ("300", "dob_legacy_filings", "d", date(2025, 9, 1), None, False, 0),  # no homes
        ("400", "dob_now_filings", "e", date(2025, 6, 30), date(2025, 12, 1), False, 5),
    ]
    for job in jobs:
        conn.execute(
            "insert into core.new_building_jobs (job_number, dataset_key, record_key, filed_on, "
            "first_permit_on, is_withdrawn, proposed_homes) values (%s, %s, %s, %s, %s, %s, %s)",
            job,
        )
    refresh(conn)
    fuel = {
        r[0]: r[1:]
        for r in conn.execute(
            "select fiscal_year, jobs_filed, homes_filed, jobs_permitted, homes_permitted "
            "from mart.fuel"
        ).fetchall()
    }
    assert fuel == {2025: (1, 5, 0, 0), 2026: (1, 12, 2, 17)}


def test_meta_names_every_source_with_its_dates(conn):
    base(conn)
    refresh(conn)
    production = one(conn, "select * from mart.meta where source_key = 'hpd_production_buildings'")
    assert production["data_through"] == date(2026, 6, 30)
    assert production["url"] == "https://data.cityofnewyork.us/d/hg8x-zxpr"
    run = one(conn, "select * from mart.meta where source_key = 'pipeline'")
    assert run["retrieved_at"] is not None


def test_marts_run_refuses_after_a_stopped_reconciliation(conn):
    base(conn)
    conn.execute(
        "insert into core.reconciliation (run_at, indicator, fiscal_year, unit, is_newest, "
        "status, is_gate) values (now(), 'total_affordable_starts', 2026, 'homes', true, "
        "'stop', true)"
    )
    conn.commit()
    with pytest.raises(marts.NotReconciled):
        marts.run(conn)


def dataset_updated(conn, dataset_key: str, when: date):
    conn.execute(
        "insert into raw.dataset_runs (dataset_key, mode, status, source_updated_at) "
        "values (%s, 'full', 'success', %s)",
        (dataset_key, f"{when.isoformat()} 15:00:00-05"),
    )


def test_quarterly_activity_counts_each_step_by_fiscal_quarter(conn):
    base(conn)
    b1 = "hpd-1-1"
    milestone(conn, "hpd-1", b1, "finished", date(2026, 8, 15), dataset="dob_now_certificates")
    milestone(conn, "hpd-1", b1, "first_permit", date(2024, 6, 1), dataset="dob_now_filings")
    milestone(conn, "hpd-1", b1, "occupied", date(2026, 9, 1), estimated=True)
    milestone(conn, "zap-1", None, "landuse_approved", date(2026, 8, 1), dataset="landuse_projects")
    dataset_updated(conn, "dob_now_filings", date(2026, 11, 30))
    dataset_updated(conn, "landuse_projects", date(2026, 11, 5))
    refresh(conn)
    rows = {
        (r[0], r[1], r[2]): r[3:]
        for r in conn.execute(
            "select step, fiscal_year, quarter, coverage, homes, units, has_estimated_homes "
            "from mart.quarterly_activity"
        ).fetchall()
    }
    # Started homes follow the scoreboard's rules: no down payment assistance, no preservation.
    assert rows[("started", 2026, 2)] == ("full", 100, 1, False)
    assert rows[("started", 2026, 3)] == ("full", 0, 0, False)
    assert rows[("started", 2026, 4)] == ("full", 50, 1, False)
    started_2026 = sum(v[1] for k, v in rows.items() if k[0] == "started" and k[1] == 2026)
    scoreboard_2026 = conn.execute(
        "select sum(started_homes) from mart.scoreboard_fy where fiscal_year = 2026 and counts = 'yes'"
    ).fetchone()[0]
    assert started_2026 == scoreboard_2026 == 150
    # The production data stop at June 30, 2026: the pledge's first quarter has no starts yet.
    assert rows[("started", 2027, 1)] == ("none", None, None, False)
    assert rows[("finished", 2027, 1)] == ("full", 100, 1, False)
    assert rows[("first_permit", 2024, 4)] == ("full", 100, 1, False)
    assert rows[("first_permit", 2027, 2)][0] == "partial"
    # Candidate homes are estimated from the project's size; estimated dates are left out.
    assert rows[("landuse_approved", 2027, 1)] == ("full", 80, 1, True)
    assert ("occupied", 2027, 1) not in rows


def test_permits_quarterly_counts_each_job_once_by_borough(conn):
    base(conn)
    jobs = [
        ("100", "dob_now_filings", "a", date(2025, 8, 1), date(2026, 1, 10), False, 10, 3),
        ("100", "housing_database", "b", date(2025, 7, 20), None, False, 12, 3),
        ("200", "dob_legacy_filings", "c", date(2025, 9, 1), date(2025, 11, 1), True, 40, 1),
        ("400", "dob_now_filings", "e", date(2025, 6, 30), date(2025, 12, 1), False, 5, 2),
        ("500", "dob_legacy_filings", "f", date(2025, 1, 1), date(2026, 2, 20), False, 7, None),
    ]
    for job in jobs:
        conn.execute(
            "insert into core.new_building_jobs (job_number, dataset_key, record_key, filed_on, "
            "first_permit_on, is_withdrawn, proposed_homes, borough) "
            "values (%s, %s, %s, %s, %s, %s, %s, %s)",
            job,
        )
    refresh(conn)
    rows = conn.execute(
        "select fiscal_year, quarter, borough, jobs, homes, coverage, data_through "
        "from mart.permits_quarterly where homes > 0 order by fiscal_year, quarter, borough"
    ).fetchall()
    assert rows == [
        (2026, 2, 2, 1, 5, "full", date(2026, 2, 20)),
        (2026, 3, 3, 1, 12, "partial", date(2026, 2, 20)),
        (2026, 3, None, 1, 7, "partial", date(2026, 2, 20)),
    ]
    # Every quarter lists the five boroughs; jobs with no borough appear only where they exist.
    per_quarter = conn.execute(
        "select count(*) filter (where borough is not null), count(*) filter (where borough is null) "
        "from mart.permits_quarterly where fiscal_year = 2026 and quarter = 2"
    ).fetchone()
    assert per_quarter == (5, 0)
    fuel = conn.execute("select homes_permitted from mart.fuel where fiscal_year = 2026").fetchone()
    assert fuel[0] == 24 == sum(r[4] for r in rows)


def test_homes_mix_splits_add_up_to_the_scoreboard(conn):
    base(conn)
    conn.execute("update core.projects set borough = community_district / 100")
    refresh(conn)
    mix = {}
    for dimension, category, homes in conn.execute(
        "select dimension, category, homes from mart.homes_mix where fiscal_year = 2026 "
        "order by dimension, category_order"
    ).fetchall():
        mix.setdefault(dimension, {})[category] = homes
    assert mix["income_band"] == {
        "0_30": 20, "31_50": 30, "51_80": 40, "81_120": 0, "121_165": 0, "not_reported": 60,
    }  # fmt: skip
    assert mix["channel"] == {"city_financed": 100, "required_share": 50}
    assert mix["path"] == {"as_of_right": 150}
    assert mix["borough"] == {"1": 50, "3": 100}
    for parts in mix.values():
        assert sum(parts.values()) == 150


def test_benchmark_comparison_pairs_each_published_figure_with_our_stage(conn):
    base(conn)
    seeds._replace_table(conn, "published_benchmarks", seeds.published_benchmarks_rows())
    stages = ("official_clock", "real_clock", "precertification", "predevelopment",
              "construction", "lease_up", "real_clock_to_occupied")  # fmt: skip
    for channel in ("city_financed", "required_share"):
        for i, stage in enumerate(stages):
            pid = f"bench-{channel}-{i}"
            project(conn, pid, 10, date(2020, 1, 1), channel=channel)
            span(conn, pid, building(conn, pid, 10), stage, date(2020, 1, 1),
                 date(2020, 1, 1) + timedelta(days=100 + i))  # fmt: skip
    refresh(conn)
    rows = conn.execute(
        "select measure, stage, our_median_days, value_text, source_url "
        "from mart.benchmark_comparison where comparison_order is not null order by comparison_order"
    ).fetchall()
    assert [r[0] for r in rows] == [
        "official_clock_median", "real_clock_median", "precertification_and_environmental_review",
        "predevelopment_and_financing", "construction_after_permits", "lease_up_median",
        "conception_to_move_in",
    ]  # fmt: skip
    # Every pair names a stage, path and channel that mart.stage_benchmarks produces.
    assert all(r[2] is not None for r in rows), rows
    assert all(r[3] and r[4].startswith("https://") for r in rows)
    # Every other published figure is listed too, without a stage, for its source name.
    published = conn.execute("select count(*) from core.published_benchmarks").fetchone()[0]
    assert conn.execute("select count(*) from mart.benchmark_comparison").fetchone()[0] == published
