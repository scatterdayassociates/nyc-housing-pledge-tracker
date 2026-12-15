"""pipeline link: build core.projects, core.buildings and core.project_links from raw,
seeds and core.link_reviews, in one transaction."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date

import numpy as np
import pandas as pd
import psycopg

from pipeline.linking import backbone, derive, rules, scoring, sources
from pipeline.linking.backbone import INCOME_BANDS

PROJECT_COLUMNS = [
    "project_id", "name", "borough", "community_district", "council_district", "channel",
    "rule_id", "path", "public_land", "is_new_construction", "quality_grade", "total_homes",
    "counted_homes", *INCOME_BANDS, "source", "is_candidate", "program_group",
    "planned_tax_benefit", "start_date", "completion_date", "homes_are_estimated",
    "grade_reason",
]  # fmt: skip
BUILDING_COLUMNS = [
    "building_id", "project_id", "bin", "bbl", "base_bbl", "address", "counted_homes",
    "start_date", "completion_date", "is_new_construction", "is_confidential",
    "house_number", "street_name", "address_key", "quality_grade", "grade_reason",
]  # fmt: skip
STORED_LINK_COLUMNS = [*rules.LINK_COLUMNS, "status", "superseded_by_review"]
STORED_PROJECT_COLUMNS = [*PROJECT_COLUMNS, "visible_on"]


@dataclass
class LinkResult:
    projects: pd.DataFrame
    buildings: pd.DataFrame
    links: pd.DataFrame
    grades: pd.DataFrame
    sources: sources.Sources


def read_reviews(conn: psycopg.Connection) -> pd.DataFrame:
    with conn.cursor() as cur:
        cur.execute(
            "select project_id, dataset_key, record_key, decision, decided_at from core.link_reviews"
        )
        rows = cur.fetchall()
    return pd.DataFrame(
        rows, columns=["project_id", "dataset_key", "record_key", "decision", "decided_at"]
    )


def build(src: sources.Sources, reviews: pd.DataFrame) -> LinkResult:
    """Every rule in order. Rules that build on earlier links see the links accepted so far,
    reviewer decisions included."""
    buildings = backbone.build_buildings(src.hpd_buildings, src.lot_map)
    projects = backbone.build_projects(src.hpd_projects, buildings)
    known = set(projects.project_id)

    def status(frames):
        return scoring.apply_status(pd.concat(frames, ignore_index=True), reviews, known)

    found = [
        rules.housing_database_id(buildings, src.jobs),
        rules.nb_job_by_bin(buildings, src.jobs),
    ]
    exact = scoring.accepted(status(found))
    found.append(rules.nb_job_by_lot(buildings, src.jobs, exact))
    found.append(rules.job_by_job_number(src.jobs, scoring.accepted(status(found))))
    found.append(
        rules.certificate(buildings, src.certificates, src.jobs, scoring.accepted(status(found)))
    )
    found.append(rules.landuse_by_lot(buildings, src.landuse, src.landuse_lots))
    found.append(rules.review_by_number(src.landuse, src.reviews, scoring.accepted(status(found))))
    found.append(rules.review_by_lot(buildings, src.reviews, src.review_lots))
    found.append(rules.review_same_block(buildings, src.reviews, src.review_lots))
    found.append(rules.lottery(buildings, src.lottery_buildings))
    # Records with a live link (automatic, accepted or waiting for review) are not candidates.
    hpd_status = status(found)
    hpd_links = hpd_status[hpd_status.status != "rejected"]

    # Candidate projects from records no housing agency project has claimed (decision 1).
    # A record on the tax lot of any housing agency building, preservation included, belongs
    # to that project's history rather than a new candidate.
    located = buildings[~buildings.is_confidential].assign(is_new_construction=True)
    on_hpd_lots = set(
        rules.landuse_by_lot(located, src.landuse, src.landuse_lots).record_key
    ) | set(rules.review_by_lot(located, src.reviews, src.review_lots).record_key)
    landuse_taken = (
        set(hpd_links[hpd_links.dataset_key == "landuse_projects"].record_key) | on_hpd_lots
    )
    zap = derive.landuse_candidates(src.landuse, landuse_taken)
    zap_reviews = zap.dropna(subset=["ceqr_number"]).merge(
        src.reviews, left_on="ceqr_number", right_on="ceqr", suffixes=("_zap", "")
    )
    zap_review_links = pd.DataFrame(
        {
            "project_id": zap_reviews.project_id,
            "building_id": None,
            "dataset_key": zap_reviews.dataset_key,
            "record_key": zap_reviews.record_key,
            "method": "review_number",
            "score": 1.0,
            "matched_on": zap_reviews.ceqr,
            "source_date": zap_reviews.first_date,
        }
    )[rules.LINK_COLUMNS]
    accepted_landuse_ceqr = set(
        src.landuse[src.landuse.record_key.isin(landuse_taken)].ceqr_number.dropna()
    )
    reviews_taken = (
        set(hpd_links[hpd_links.dataset_key == "review_projects"].record_key)
        | set(src.reviews[src.reviews.ceqr.isin(accepted_landuse_ceqr)].record_key)
        | set(zap_review_links.record_key)
        | on_hpd_lots
    )
    ceqr = derive.review_candidates(src.reviews, reviews_taken)
    candidates = pd.concat([zap, ceqr], ignore_index=True)
    known |= set(candidates.project_id)
    found.append(derive.candidate_self_links(candidates))
    found.append(zap_review_links)
    links = status(found)

    # Grades and path.
    grades = derive.building_grades(buildings, projects, links, src.jobs, src.certificates)
    buildings = buildings.merge(
        grades[["building_id", "quality_grade", "grade_reason"]], on="building_id", how="left"
    )
    by_project = derive.project_grades(grades)
    projects = projects.join(by_project, on="project_id")
    projects["path"] = derive.paths(projects, links, src.landuse)

    candidates["quality_grade"] = None
    candidates["grade_reason"] = None
    candidates["public_land"] = None
    for column in ("council_district", "program_group", "planned_tax_benefit", "start_date",
                   "completion_date", *INCOME_BANDS):  # fmt: skip
        candidates[column] = None
    projects = pd.concat(
        [projects[PROJECT_COLUMNS], candidates[PROJECT_COLUMNS]], ignore_index=True
    )
    projects = projects.drop_duplicates("project_id").sort_values("project_id")
    links = links[links.project_id.isin(set(projects.project_id))]
    links = links.sort_values(scoring.KEY).reset_index(drop=True)
    projects["visible_on"] = projects.project_id.map(
        derive.visible_on(links, src.landuse, src.reviews, projects.set_index("project_id").channel)
    )
    return LinkResult(projects, buildings, links, grades, src)


def _clean(value):
    if value is None:
        return None
    if isinstance(value, float):  # pandas turns integer columns with blanks into floats
        if math.isnan(value):
            return None
        return int(value) if value.is_integer() else value
    if value is pd.NaT or (not isinstance(value, str | date) and pd.isna(value)):
        return None
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        return int(value) if float(value).is_integer() else float(value)
    if isinstance(value, np.bool_):
        return bool(value)
    if isinstance(value, pd.Timestamp):
        return value.date()
    return value


JOB_COLUMNS = [
    "job_number", "dataset_key", "record_key", "filed_on", "first_permit_on", "is_withdrawn",
    "proposed_homes", "borough",
]  # fmt: skip


# The first day of Fiscal Year 2014, the scoreboard's first year. Older jobs are never shown.
JOBS_FROM = pd.Timestamp("2013-07-01")


def new_building_jobs(jobs: pd.DataFrame) -> pd.DataFrame:
    """New building job records citywide, filed or permitted since Fiscal Year 2014, for the
    fuel and quarterly permit views (one row per source record), each with its borough."""
    frame = jobs.rename(
        columns={"filed": "filed_on", "permit": "first_permit_on", "withdrawn": "is_withdrawn"}
    ).drop_duplicates(["dataset_key", "record_key"])
    recent = (pd.to_datetime(frame.filed_on) >= JOBS_FROM) | (
        pd.to_datetime(frame.first_permit_on) >= JOBS_FROM
    )
    # Keep every record of a recent job, so its earliest dates across sources stay exact.
    keep = recent.groupby(frame.job_number).transform("any")
    return frame[keep]


def _copy(cur, table: str, frame: pd.DataFrame, columns: list[str]) -> None:
    with cur.copy(f"copy {table} ({', '.join(columns)}) from stdin") as copy:
        for row in frame[columns].itertuples(index=False, name=None):
            copy.write_row(tuple(_clean(v) for v in row))


def write(conn: psycopg.Connection, result: LinkResult) -> None:
    with conn.cursor() as cur:
        for table in ("core.stage_spans", "core.milestones", "core.project_links",
                      "core.buildings", "core.projects", "core.lot_map",
                      "core.new_building_jobs"):  # fmt: skip
            cur.execute(f"delete from {table}")
        _copy(cur, "core.lot_map", result.sources.lot_map, ["bbl", "base_bbl", "source"])
        _copy(cur, "core.new_building_jobs", new_building_jobs(result.sources.jobs), JOB_COLUMNS)
        _copy(cur, "core.projects", result.projects, STORED_PROJECT_COLUMNS)
        _copy(cur, "core.buildings", result.buildings, BUILDING_COLUMNS)
        _copy(cur, "core.project_links", result.links, STORED_LINK_COLUMNS)


def run(conn: psycopg.Connection) -> LinkResult:
    result = build(sources.load(conn), read_reviews(conn))
    write(conn, result)
    conn.commit()
    return result
