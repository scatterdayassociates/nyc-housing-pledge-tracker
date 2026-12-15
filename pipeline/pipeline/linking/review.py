"""pipeline review: write queued links to a spreadsheet, and apply the decisions made in it.

Decisions go to core.link_reviews, the only table people edit. The next `pipeline link`
applies them, and they override the automatic status every run after that.
"""

from __future__ import annotations

import csv
from pathlib import Path

import psycopg

COLUMNS = [
    "decision", "note", "project_id", "project_name", "project_address", "project_start",
    "dataset_key", "record_key", "method", "score", "matched_on", "record_date",
    "record_name", "record_detail", "record_url",
]  # fmt: skip
DECISIONS = {"accept", "reject"}

# The queue is defined once, in the core.link_review_queue view (db/migrations/0008), which the
# admin review page reads too.
QUEUE_SQL = """
select project_id, project_name, project_address, project_start,
       dataset_key, record_key, method, score, matched_on, record_date,
       record_name, record_detail, record_url
from core.link_review_queue
order by dataset_key, score desc, project_id, record_key
"""


def export_queue(conn: psycopg.Connection, path: Path) -> int:
    with conn.cursor() as cur:
        cur.execute(QUEUE_SQL)
        rows = cur.fetchall()
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(COLUMNS)
        for row in rows:
            writer.writerow(["", "", *row])
    return len(rows)


class ReviewFileError(ValueError):
    pass


def read_decisions(path: Path) -> list[dict]:
    """Rows with a decision of accept or reject; blank decisions are skipped."""
    with path.open(newline="") as handle:
        reader = csv.DictReader(handle)
        missing = {"decision", "project_id", "dataset_key", "record_key"} - set(
            reader.fieldnames or []
        )
        if missing:
            raise ReviewFileError(f"review file is missing columns: {', '.join(sorted(missing))}")
        decisions = []
        for line, row in enumerate(reader, start=2):
            decision = (row.get("decision") or "").strip().lower()
            if not decision:
                continue
            if decision not in DECISIONS:
                raise ReviewFileError(
                    f"line {line}: decision must be accept or reject, not {decision!r}"
                )
            decisions.append(
                {
                    "project_id": row["project_id"].strip(),
                    "dataset_key": row["dataset_key"].strip(),
                    "record_key": row["record_key"].strip(),
                    "decision": decision,
                    "note": (row.get("note") or "").strip() or None,
                }
            )
    return decisions


def apply_decisions(conn: psycopg.Connection, decisions: list[dict], reviewer: str) -> int:
    """Insert every decision; each must name a project that exists. Returns the number saved."""
    if not reviewer.strip():
        raise ReviewFileError("a reviewer name is required")
    with conn.cursor() as cur:
        cur.execute("select project_id from core.projects")
        projects = {r[0] for r in cur.fetchall()}
        unknown = sorted({d["project_id"] for d in decisions} - projects)
        if unknown:
            raise ReviewFileError(f"unknown projects: {', '.join(unknown[:10])}")
        cur.executemany(
            "insert into core.link_reviews "
            "(dataset_key, record_key, project_id, decision, reviewer, note) "
            "values (%(dataset_key)s, %(record_key)s, %(project_id)s, %(decision)s, "
            "%(reviewer)s, %(note)s)",
            [{**d, "reviewer": reviewer} for d in decisions],
        )
    conn.commit()
    return len(decisions)
