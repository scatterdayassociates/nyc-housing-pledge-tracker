"""Scores to statuses, with reviewer decisions overriding automatic ones."""

from __future__ import annotations

import pandas as pd

from pipeline.linking.rules import LINK_COLUMNS

AUTO_ACCEPT = 0.8
REVIEW_FLOOR = 0.5
KEY = ["project_id", "dataset_key", "record_key"]


def best_per_record(links: pd.DataFrame) -> pd.DataFrame:
    """One link per project and record: the highest score wins; ties keep the first rule."""
    if links.empty:
        return links.reindex(columns=LINK_COLUMNS)
    ordered = links.assign(_order=range(len(links))).sort_values(
        ["score", "_order"], ascending=[False, True]
    )
    return ordered.drop_duplicates(KEY).drop(columns="_order").sort_values(KEY)


def status_for(score: float) -> str | None:
    if score >= AUTO_ACCEPT:
        return "auto"
    if score >= REVIEW_FLOOR:
        return "queued"
    return None


def latest_reviews(reviews: pd.DataFrame) -> pd.DataFrame:
    """The latest decision for each project and record."""
    if reviews.empty:
        return pd.DataFrame(columns=[*KEY, "decision"])
    ordered = reviews.sort_values("decided_at")
    return ordered.drop_duplicates(KEY, keep="last")[[*KEY, "decision"]]


def apply_status(
    links: pd.DataFrame, reviews: pd.DataFrame, known_projects: set[str]
) -> pd.DataFrame:
    """Statuses from scores, then reviewer decisions. A reviewed link that no rule produced
    this run is kept, from the review, as long as its project still exists."""
    links = best_per_record(links).astype({"score": float})
    links = links.assign(status=links.score.map(status_for))
    links = links[links.status.notna()]
    decisions = latest_reviews(reviews)
    merged = links.astype(object).merge(
        decisions.astype(object), on=KEY, how="outer", indicator=True
    )
    from_rules = (merged._merge != "right_only").tolist()
    decision = merged.decision.tolist()
    reviewed_status = {"accept": "accepted", "reject": "rejected"}
    status, method, score, superseded = [], [], [], []
    for i, d in enumerate(decision):
        old_status = merged.status.iat[i] if from_rules[i] else None
        new_status = reviewed_status.get(d) if isinstance(d, str) else None
        status.append(new_status or old_status)
        superseded.append(bool(new_status) and new_status != old_status)
        method.append(merged.method.iat[i] if from_rules[i] else "review")
        score.append(
            float(merged.score.iat[i]) if from_rules[i] else (1.0 if d == "accept" else 0.0)
        )
    merged = merged.assign(
        status=status, method=method, score=score, superseded_by_review=superseded
    )
    merged = merged[merged.project_id.isin(known_projects)]
    return merged.drop(columns=["decision", "_merge"]).reset_index(drop=True)


def accepted(links: pd.DataFrame) -> pd.DataFrame:
    """Links counted downstream: automatic (score 0.8 or more) or accepted by a reviewer."""
    if links.empty or "status" not in links:
        return links.iloc[0:0]
    return links[links.status.isin(["auto", "accepted"])]
