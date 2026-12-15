"""Ten hand-checked projects, linked end to end from their real source rows.

See fixtures/linking/expected.yaml for what each project tests and how it was checked.
"""

import json
from datetime import date
from pathlib import Path

import pytest
import yaml

from pipeline.linking import link, review
from pipeline.model import run as stages
from pipeline.sources import seeds
from pipeline.sources.socrata import payload_hash

FIXTURES = Path(__file__).parent / "fixtures" / "linking"
EXPECTED = yaml.safe_load((FIXTURES / "expected.yaml").read_text())
PROJECTS = {p["project_id"]: p for p in EXPECTED["projects"]}
AS_OF = date(2026, 12, 8)


def _load(conn):
    records = json.loads((FIXTURES / "raw_records.json").read_text())
    with conn.cursor() as cur:
        cur.executemany(
            "insert into raw.records (dataset_key, record_key, payload, payload_hash) "
            "values (%s, %s, %s, %s)",
            [
                (
                    r["dataset_key"],
                    r["record_key"],
                    json.dumps(r["payload"]),
                    payload_hash(r["payload"]),
                )
                for r in records
            ],
        )
    seeds._replace_table(conn, "counting_rules", seeds.counting_rules_rows())
    seeds._replace_table(conn, "published_benchmarks", seeds.published_benchmarks_rows())
    conn.commit()


def _links(conn, project_id):
    rows = conn.execute(
        "select dataset_key, record_key, method, status from core.project_links "
        "where project_id = %s",
        (project_id,),
    ).fetchall()
    return {(d, k): (m, s) for d, k, m, s in rows}


@pytest.fixture
def linked(conn):
    _load(conn)
    link.run(conn)
    return conn


def test_fixture_projects_link_as_checked_by_hand(linked):
    conn = linked
    for project_id, expected in PROJECTS.items():
        row = conn.execute(
            "select channel, rule_id, path, quality_grade from core.projects where project_id = %s",
            (project_id,),
        ).fetchone()
        assert row == (
            expected["channel"], expected["rule_id"], expected["path"], expected["quality_grade"],
        ), project_id  # fmt: skip
        links = _links(conn, project_id)
        others = {k: v for k, v in links.items() if v[0] != "certificate"}
        want = {(d, k): (m, s) for d, k, m, s in expected["links"]}
        assert others == want, project_id
        certificates = sum(1 for m, _ in links.values() if m == "certificate")
        assert certificates == expected["certificates"], project_id
        for dataset_key, record_key in expected.get("not_linked", []):
            assert (dataset_key, record_key) not in links, (project_id, record_key)


def _milestones(conn, project_id):
    return {
        tuple(row)
        for row in conn.execute(
            "select building_id, milestone, occurred_on, dataset_key, is_estimated "
            "from core.milestones where project_id = %s",
            (project_id,),
        ).fetchall()
    }


def _spans(conn, project_id):
    return {
        (b, stage, "open" if is_open else days, estimated)
        for b, stage, days, is_open, estimated in conn.execute(
            "select building_id, stage, days, is_open, is_estimated from core.stage_spans "
            "where project_id = %s",
            (project_id,),
        ).fetchall()
    }


def test_fixture_milestones_and_spans_as_checked_by_hand(linked):
    conn = linked
    result = stages.run(conn, notes="", as_of=AS_OF)
    for project_id, expected in EXPECTED["stages"].items():
        assert _milestones(conn, project_id) == {tuple(m) for m in expected["milestones"]}, (
            project_id
        )
        assert _spans(conn, project_id) == {tuple(s) for s in expected["spans"]}, project_id
    # Every comparison is computed against the seeded published figures.
    assert {c.comparison.measure for c in result.comparisons} >= {
        "official_clock_median", "real_clock_median",
    }  # fmt: skip
    # A second run gives the same tables.
    before = (
        conn.execute("select * from core.milestones order by 1, 2, 3, 4").fetchall(),
        conn.execute("select * from core.stage_spans order by 1, 2, 3, 4").fetchall(),
    )
    stages.run(conn, notes="", as_of=AS_OF)
    assert before == (
        conn.execute("select * from core.milestones order by 1, 2, 3, 4").fetchall(),
        conn.execute("select * from core.stage_spans order by 1, 2, 3, 4").fetchall(),
    )


def test_benchmark_view_leaves_out_grade_c_buildings(linked):
    conn = linked
    stages.run(conn, notes="", as_of=AS_OF)
    # hpd-70522 is grade C (no new building job): its closed real clock is not in the view.
    counted = conn.execute(
        "select closed_spans from mart.stage_benchmarks "
        "where stage = 'real_clock' and path = 'all' and project_type = 'all'"
    ).fetchone()[0]
    eligible = conn.execute(
        "select count(*) from core.stage_spans s join core.buildings b using (building_id) "
        "where s.stage = 'real_clock' and not s.is_open and b.quality_grade in ('A', 'B')"
    ).fetchone()[0]
    assert counted == eligible
    assert conn.execute(
        "select count(*) from core.stage_spans where project_id = 'hpd-70522' "
        "and stage = 'real_clock' and not is_open"
    ).fetchone()[0] == 1  # fmt: skip


def test_reviewer_decisions_override_on_rerun(linked):
    conn = linked
    decisions = [
        {"project_id": p, "dataset_key": d, "record_key": k, "decision": x, "note": None}
        for p, d, k, x in EXPECTED["after_review"]["decisions"]
    ]
    assert review.apply_decisions(conn, decisions, reviewer="test") == len(decisions)
    link.run(conn)
    expect = EXPECTED["after_review"]["expect"]
    for project_id, dataset_key, record_key, method, status in expect["links"]:
        assert _links(conn, project_id)[(dataset_key, record_key)] == (method, status)
    for project_id, path in expect["paths"].items():
        assert conn.execute(
            "select path from core.projects where project_id = %s", (project_id,)
        ).fetchone() == (path,)
    # Unreviewed links keep their automatic status.
    assert _links(conn, "hpd-75440")[("review_projects", "row-r32z_j5dr-y8vb")] == (
        "review_lot", "queued",
    )  # fmt: skip
    # Reviewer decisions carry through to milestones and stage spans.
    stages.run(conn, notes="", as_of=AS_OF)
    for project_id, want in EXPECTED["stages_after_review"].items():
        got = dict(
            conn.execute(
                "select milestone, occurred_on from core.milestones "
                "where project_id = %s and building_id is null",
                (project_id,),
            ).fetchall()
        )
        for milestone in ("first_public_trace", "landuse_certified", "landuse_approved"):
            assert got[milestone] == want[milestone], (project_id, milestone)
        spans = dict(
            conn.execute(
                "select stage, days from core.stage_spans "
                "where project_id = %s and building_id is null",
                (project_id,),
            ).fetchall()
        )
        assert spans == want["spans"], project_id
    # A third run with the same decisions gives the same answer.
    before = conn.execute("select * from core.project_links order by 1, 2, 3").fetchall()
    link.run(conn)
    assert conn.execute("select * from core.project_links order by 1, 2, 3").fetchall() == before


def test_review_queue_round_trip(linked, tmp_path):
    conn = linked
    path = tmp_path / "queue.csv"
    queued = review.export_queue(conn, path)
    assert (
        queued
        == conn.execute(
            "select count(*) from core.project_links where status = 'queued'"
        ).fetchone()[0]
    )
    rows = path.read_text().splitlines()
    assert rows[0].startswith("decision,note,project_id")
    # Fill in one decision and leave the rest blank.
    header, first, *rest = rows
    filled = tmp_path / "filled.csv"
    filled.write_text("\n".join([header, "accept" + first, *rest]) + "\n")
    decisions = review.read_decisions(filled)
    assert len(decisions) == 1 and decisions[0]["decision"] == "accept"
    bad = tmp_path / "bad.csv"
    bad.write_text("\n".join([header, "maybe" + first]) + "\n")
    with pytest.raises(review.ReviewFileError):
        review.read_decisions(bad)


# The same statement the admin review page runs (web/app/admin/review/decide/route.ts): it saves a
# decision only for a link that is still queued.
SAVE_SQL = (
    "insert into core.link_reviews (dataset_key, record_key, project_id, decision, reviewer, note) "
    "select dataset_key, record_key, project_id, %s, %s, %s from core.link_review_queue "
    "where project_id = %s and dataset_key = %s and record_key = %s returning decided_at"
)


def test_review_page_decision_shows_as_saved_then_applies_at_the_next_link_run(linked):
    conn = linked
    queue = conn.execute(
        "select project_id, dataset_key, record_key, saved_decision from core.link_review_queue "
        "order by project_id, dataset_key, record_key"
    ).fetchall()
    queued = conn.execute(
        "select count(*) from core.project_links where status = 'queued'"
    ).fetchone()[0]
    assert len(queue) == queued > 0
    assert all(row[3] is None for row in queue)
    project_id, dataset_key, record_key, _ = queue[0]

    saved = conn.execute(
        SAVE_SQL,
        ("accept", "test", "same lot after renumbering", project_id, dataset_key, record_key),
    ).fetchall()
    assert len(saved) == 1
    # A link that isn't queued can't be decided from the page.
    assert (
        conn.execute(
            SAVE_SQL, ("accept", "test", None, project_id, dataset_key, "no-such-record")
        ).fetchall()
        == []
    )
    conn.commit()
    row = conn.execute(
        "select saved_decision, saved_by, saved_note from core.link_review_queue "
        "where project_id = %s and dataset_key = %s and record_key = %s",
        (project_id, dataset_key, record_key),
    ).fetchone()
    assert row == ("accept", "test", "same lot after renumbering")

    # The next pipeline link applies it, and the link leaves the queue.
    link.run(conn)
    status = _links(conn, project_id)[(dataset_key, record_key)][1]
    assert status == "accepted"
    assert (
        conn.execute(
            "select count(*) from core.link_review_queue where project_id = %s and record_key = %s",
            (project_id, record_key),
        ).fetchone()[0]
        == 0
    )
