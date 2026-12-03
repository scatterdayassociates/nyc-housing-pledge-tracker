"""Ten hand-checked projects, linked end to end from their real source rows.

See fixtures/linking/expected.yaml for what each project tests and how it was checked.
"""

import json
from pathlib import Path

import pytest
import yaml

from pipeline.linking import link, review
from pipeline.sources import seeds
from pipeline.sources.socrata import payload_hash

FIXTURES = Path(__file__).parent / "fixtures" / "linking"
EXPECTED = yaml.safe_load((FIXTURES / "expected.yaml").read_text())
PROJECTS = {p["project_id"]: p for p in EXPECTED["projects"]}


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
