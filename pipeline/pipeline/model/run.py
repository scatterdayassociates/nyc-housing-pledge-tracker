"""pipeline stages: milestones and stage spans from core links, then the benchmark view and its
comparison with published figures. One transaction for the core tables."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd
import psycopg

from pipeline.linking import sources
from pipeline.linking.link import _copy
from pipeline.model import benchmarks, milestones, stages


@dataclass
class StagesResult:
    milestones: pd.DataFrame
    spans: pd.DataFrame
    out_of_order: pd.DataFrame
    view: list[dict]
    comparisons: list[benchmarks.Result]
    buildings: pd.DataFrame  # with the project's rule_id and is_candidate
    channels: pd.DataFrame  # project_id, channel
    as_of: date


def _frame(conn: psycopg.Connection, sql: str) -> pd.DataFrame:
    with conn.cursor() as cur:
        cur.execute(sql)
        columns = [c.name for c in cur.description]
        return pd.DataFrame(cur.fetchall(), columns=columns)


def read_core(conn: psycopg.Connection) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    projects = _frame(
        conn,
        "select project_id, channel, rule_id, path, is_new_construction, is_candidate, "
        "quality_grade, start_date, completion_date from core.projects",
    )
    buildings = _frame(
        conn,
        "select building_id, project_id, start_date, completion_date, is_new_construction, "
        "is_confidential, quality_grade from core.buildings",
    )
    links = _frame(
        conn,
        "select project_id, building_id, dataset_key, record_key, method, status, source_date "
        "from core.project_links",
    )
    return projects, buildings, links


def lottery_history(conn: psycopg.Connection) -> pd.DataFrame:
    return _frame(
        conn,
        "select record_key, changed_at, payload->>'lottery_id' as lottery_id, "
        "payload->>'lottery_status' as lottery_status from raw.record_history "
        "where dataset_key = 'lotteries'",
    )


def read_view(conn: psycopg.Connection) -> list[dict]:
    view = _frame(conn, "select * from mart.stage_benchmarks order by 1, 2, 3")
    return view.to_dict("records")


def published(conn: psycopg.Connection) -> list[dict]:
    return _frame(conn, "select * from core.published_benchmarks").to_dict("records")


def write(conn: psycopg.Connection, found: pd.DataFrame, spans: pd.DataFrame) -> None:
    with conn.cursor() as cur:
        cur.execute("delete from core.stage_spans")
        cur.execute("delete from core.milestones")
        _copy(cur, "core.milestones", found, milestones.MILESTONE_COLUMNS)
        _copy(cur, "core.stage_spans", spans, stages.SPAN_COLUMNS)
        cur.execute("refresh materialized view mart.stage_benchmarks")


def run(conn: psycopg.Connection, notes: str, as_of: date | None = None) -> StagesResult:
    as_of = as_of or date.today()
    projects, buildings, links = read_core(conn)
    src = sources.load(conn)
    found = milestones.build(
        projects, buildings, links, src.jobs, src.certificates, src.landuse, src.reviews,
        src.lottery_buildings, lottery_history(conn), as_of,
    )  # fmt: skip
    result = stages.build(found, projects, buildings, as_of)
    write(conn, found, result.spans)
    conn.commit()
    view = read_view(conn)
    comparisons = benchmarks.compare(view, published(conn), notes)
    return StagesResult(
        milestones=found,
        spans=result.spans,
        out_of_order=result.out_of_order,
        view=view,
        comparisons=comparisons,
        buildings=buildings.merge(
            projects[["project_id", "rule_id", "is_candidate"]], on="project_id"
        ),
        channels=projects[["project_id", "channel"]],
        as_of=as_of,
    )
