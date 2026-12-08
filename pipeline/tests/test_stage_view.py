"""mart.stage_benchmarks: which spans count, and the medians it reports."""

from datetime import date

from pipeline.sources import seeds


def _project(conn, project_id, *, rule="city_financed_new", grade="A", new=True, candidate=False):
    conn.execute(
        "insert into core.projects (project_id, channel, rule_id, path, is_new_construction, "
        "quality_grade, is_candidate, source) values (%s, 'city_financed', %s, 'as_of_right', "
        "%s, %s, %s, %s)",
        (project_id, rule, new, grade, candidate, "candidate" if candidate else "hpd"),
    )
    conn.execute(
        "insert into core.buildings (building_id, project_id, is_new_construction, "
        "quality_grade) values (%s, %s, %s, %s)",
        (f"{project_id}-1", project_id, new, grade),
    )


def _span(conn, project_id, days, *, is_open=False):
    conn.execute(
        "insert into core.stage_spans (project_id, building_id, stage, entered_on, exited_on, "
        "is_open, days) values (%s, %s, 'official_clock', %s, %s, %s, %s)",
        (project_id, f"{project_id}-1", date(2020, 1, 1), None if is_open else date(2021, 1, 1),
         is_open, None if is_open else days),
    )  # fmt: skip


def test_view_counts_closed_spans_of_eligible_new_construction_only(conn):
    seeds._replace_table(conn, "counting_rules", seeds.counting_rules_rows())
    for i, days in enumerate((100, 200, 300, 400, 500)):
        _project(conn, f"hpd-{i}")
        _span(conn, f"hpd-{i}", days)
    _project(conn, "hpd-open")
    _span(conn, "hpd-open", None, is_open=True)
    for project_id, kwargs in {
        "hpd-grade-c": {"grade": "C"},
        "hpd-dpa": {"rule": "down_payment_assistance"},
        "hpd-preservation": {"new": False},
        "zap-candidate": {"candidate": True},
    }.items():
        _project(conn, project_id, **kwargs)
        _span(conn, project_id, 9999)
    conn.execute("refresh materialized view mart.stage_benchmarks")
    row = conn.execute(
        "select closed_spans, buildings, projects, median_days, p80_days, open_spans "
        "from mart.stage_benchmarks where stage = 'official_clock' and path = 'all' "
        "and project_type = 'all'"
    ).fetchone()
    assert row == (5, 5, 5, 300, 420, 1)
    paths = conn.execute(
        "select path, project_type, closed_spans from mart.stage_benchmarks "
        "where stage = 'official_clock' order by 1, 2"
    ).fetchall()
    assert paths == [
        ("all", "all", 5),
        ("all", "city_financed", 5),
        ("as_of_right", "all", 5),
        ("as_of_right", "city_financed", 5),
    ]
