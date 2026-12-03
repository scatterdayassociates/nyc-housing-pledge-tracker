from datetime import UTC, datetime

import pandas as pd

from pipeline.linking import scoring
from pipeline.linking.rules import LINK_COLUMNS


def link(record_key, score, method="rule", project_id="hpd-1", dataset_key="landuse_projects"):
    return {
        "project_id": project_id,
        "building_id": "hpd-1-1",
        "dataset_key": dataset_key,
        "record_key": record_key,
        "method": method,
        "score": score,
        "matched_on": "x",
        "source_date": None,
    }


def links(*rows):
    return pd.DataFrame(list(rows), columns=LINK_COLUMNS)


def reviews(*rows):
    return pd.DataFrame(
        [
            {
                "project_id": r[0],
                "dataset_key": "landuse_projects",
                "record_key": r[1],
                "decision": r[2],
                "decided_at": r[3],
            }
            for r in rows
        ],
        columns=["project_id", "dataset_key", "record_key", "decision", "decided_at"],
    )


NO_REVIEWS = reviews()
T1 = datetime(2026, 12, 6, 10, tzinfo=UTC)
T2 = datetime(2026, 12, 6, 11, tzinfo=UTC)


def test_best_score_per_record_wins():
    best = scoring.best_per_record(links(link("a", 0.7, "lot"), link("a", 0.9, "name")))
    assert best.method.tolist() == ["name"]
    tie = scoring.best_per_record(links(link("a", 1.0, "first"), link("a", 1.0, "second")))
    assert tie.method.tolist() == ["first"]


def test_status_thresholds():
    assert scoring.status_for(1.0) == "auto"
    assert scoring.status_for(0.8) == "auto"
    assert scoring.status_for(0.79) == "queued"
    assert scoring.status_for(0.5) == "queued"
    assert scoring.status_for(0.49) is None


def test_low_scores_are_dropped():
    out = scoring.apply_status(links(link("a", 0.4), link("b", 0.6)), NO_REVIEWS, {"hpd-1"})
    assert out.record_key.tolist() == ["b"]
    assert out.status.tolist() == ["queued"]


def test_reviewer_accept_and_reject_override_automatic_status():
    found = links(link("queued", 0.6), link("auto", 1.0))
    decided = reviews(("hpd-1", "queued", "accept", T1), ("hpd-1", "auto", "reject", T1))
    out = scoring.apply_status(found, decided, {"hpd-1"}).set_index("record_key")
    assert out.loc["queued", "status"] == "accepted"
    assert out.loc["auto", "status"] == "rejected"
    assert out.superseded_by_review.all()
    # A rerun with the same rules and decisions gives the same answer.
    again = scoring.apply_status(found, decided, {"hpd-1"}).set_index("record_key")
    assert again.status.to_dict() == out.status.to_dict()


def test_latest_decision_wins():
    found = links(link("a", 0.6))
    decided = reviews(("hpd-1", "a", "accept", T1), ("hpd-1", "a", "reject", T2))
    out = scoring.apply_status(found, decided, {"hpd-1"})
    assert out.status.tolist() == ["rejected"]


def test_accepting_an_automatic_link_is_not_a_change():
    out = scoring.apply_status(
        links(link("a", 1.0)), reviews(("hpd-1", "a", "accept", T1)), {"hpd-1"}
    )
    assert out.status.tolist() == ["accepted"]
    assert out.superseded_by_review.tolist() == [True]  # auto became accepted


def test_reviewed_link_survives_when_no_rule_produces_it():
    decided = reviews(("hpd-1", "gone", "accept", T1), ("hpd-9", "x", "accept", T1))
    out = scoring.apply_status(links(), decided, {"hpd-1"})
    assert out.record_key.tolist() == ["gone"]  # hpd-9 no longer exists
    assert out.status.tolist() == ["accepted"]
    assert out.method.tolist() == ["review"]


def test_accepted_means_auto_or_reviewer_accepted():
    out = scoring.apply_status(
        links(link("a", 1.0), link("b", 0.6), link("c", 0.6)),
        reviews(("hpd-1", "c", "accept", T1)),
        {"hpd-1"},
    )
    assert sorted(scoring.accepted(out).record_key) == ["a", "c"]
