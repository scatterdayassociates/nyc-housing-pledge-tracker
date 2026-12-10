"""Matching rules from section 6 of the build plan, one pure function each.

Every rule takes pandas tables and returns candidate links with LINK_COLUMNS. Rules that
build on earlier links take `accepted`: links with status auto or accepted (decision E).
"""

from __future__ import annotations

from datetime import date

import pandas as pd
from rapidfuzz import fuzz

from pipeline.linking import keys

LINK_COLUMNS = [
    "project_id", "building_id", "dataset_key", "record_key",
    "method", "score", "matched_on", "source_date",
]  # fmt: skip

JOB_BEFORE_YEARS, JOB_AFTER_YEARS = 8, 2
LANDUSE_BEFORE_YEARS = 12
REVIEW_BEFORE_YEARS = 12
LOTTERY_AFTER_YEARS = 5
NAME_MATCH = 85
SAME_BLOCK_NAME_MATCH = 90
MAX_LOTS = 50  # applications touching more lots (area rezonings) are not linked by tax lot


def _years(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year + years)
    except ValueError:  # February 29
        return d.replace(year=d.year + years, day=28)


def within(source: date | None, start: date | None, before: int, after: int) -> bool:
    """True when source falls from `before` years before start to `after` years after."""
    if source is None or start is None or pd.isna(source) or pd.isna(start):
        return False
    return _years(start, -before) <= source <= _years(start, after)


def _empty() -> pd.DataFrame:
    return pd.DataFrame(columns=LINK_COLUMNS)


def _links(df: pd.DataFrame, method: str, score, matched_on: str, source_date: str):
    if df.empty:
        return _empty()
    out = pd.DataFrame(
        {
            "project_id": df.project_id,
            "building_id": df.building_id,
            "dataset_key": df.dataset_key,
            "record_key": df.record_key,
            "method": method,
            "score": score if not isinstance(score, str) else df[score],
            "matched_on": df[matched_on].astype(str),
            "source_date": df[source_date],
        }
    )
    return out[LINK_COLUMNS].reset_index(drop=True)


def linkable(buildings: pd.DataFrame) -> pd.DataFrame:
    """New construction buildings that have a location to match on."""
    return buildings[buildings.is_new_construction & ~buildings.is_confidential]


# ---------------------------------------------------------------------------- jobs


def housing_database_id(buildings: pd.DataFrame, jobs: pd.DataFrame) -> pd.DataFrame:
    """The Housing Database's hpd_id ('project id/building id') names the building directly."""
    hdb = jobs[(jobs.dataset_key == "housing_database") & jobs.hpd_id.notna()].copy()
    hdb["hpd_key"] = hdb.hpd_id.str.strip()
    b = buildings.assign(hpd_key=buildings.hpd_project_id + "/" + buildings.hpd_building_id)
    joined = b.merge(hdb, on="hpd_key", suffixes=("", "_job"))
    return _links(joined, "housing_database_id", 1.0, "hpd_key", "filed")


def nb_job_by_bin(buildings: pd.DataFrame, jobs: pd.DataFrame) -> pd.DataFrame:
    """Building Identification Number, filed 8 years before to 2 years after the start."""
    b = linkable(buildings).dropna(subset=["bin"])
    joined = b.merge(jobs.dropna(subset=["bin"]), on="bin", suffixes=("", "_job"))
    keep = [
        within(f, s, JOB_BEFORE_YEARS, JOB_AFTER_YEARS)
        for f, s in zip(joined.filed, joined.start_date, strict=True)
    ]
    return _links(joined[keep], "nb_job_by_bin", 1.0, "bin", "filed")


def nb_job_by_lot(buildings: pd.DataFrame, jobs: pd.DataFrame, found: pd.DataFrame) -> pd.DataFrame:
    """Base tax lot, same window, only for buildings with no job found by an exact rule."""
    done = set(found.building_id)
    b = linkable(buildings).dropna(subset=["base_bbl"])
    b = b[~b.building_id.isin(done)]
    joined = b.merge(jobs.dropna(subset=["base_bbl"]), on="base_bbl", suffixes=("", "_job"))
    keep = [
        within(f, s, JOB_BEFORE_YEARS, JOB_AFTER_YEARS)
        for f, s in zip(joined.filed, joined.start_date, strict=True)
    ]
    return _links(joined[keep], "nb_job_by_lot", 0.8, "base_bbl", "filed")


def job_by_job_number(jobs: pd.DataFrame, accepted: pd.DataFrame) -> pd.DataFrame:
    """A filing in another job source with the same job number as an accepted job."""
    job_links = accepted[accepted.dataset_key.isin(jobs.dataset_key.unique())]
    if job_links.empty:
        return _empty()
    numbered = job_links.merge(
        jobs[["dataset_key", "record_key", "job_number"]], on=["dataset_key", "record_key"]
    )
    joined = numbered[["project_id", "building_id", "job_number", "dataset_key"]].merge(
        jobs, on="job_number", suffixes=("_link", "")
    )
    joined = joined[joined.dataset_key != joined.dataset_key_link]
    joined = joined.drop_duplicates(["project_id", "dataset_key", "record_key"])
    return _links(joined, "job_number", 1.0, "job_number", "filed")


# ---------------------------------------------------------------------------- certificates


def certificate(
    buildings: pd.DataFrame,
    certificates: pd.DataFrame,
    jobs: pd.DataFrame,
    accepted: pd.DataFrame,
) -> pd.DataFrame:
    """Building Identification Number, or the job number of an accepted job, issued on or
    after the job's filing date. With no accepted job, on or after the start date less the
    job window's two years."""
    job_links = accepted[accepted.dataset_key.isin(jobs.dataset_key.unique())].merge(
        jobs[["dataset_key", "record_key", "job_number", "filed"]],
        on=["dataset_key", "record_key"],
    )
    first_filed = job_links.groupby("building_id").filed.min()
    b = linkable(buildings).copy()
    b["job_filed"] = b.building_id.map(first_filed)

    by_bin = b.dropna(subset=["bin"]).merge(
        certificates.dropna(subset=["bin"]), on="bin", suffixes=("", "_c")
    )
    by_bin["matched"] = by_bin.bin
    by_job = (
        job_links[["project_id", "building_id", "job_number"]]
        .drop_duplicates()
        .merge(certificates.dropna(subset=["job_number"]), on="job_number")
        .merge(b[["building_id", "start_date", "job_filed"]], on="building_id")
    )
    by_job["matched"] = by_job.job_number
    joined = pd.concat([by_job, by_bin], ignore_index=True)

    def ok(issued, filed, start):
        if issued is None or pd.isna(issued):
            return False
        if filed is not None and not pd.isna(filed):
            return issued >= filed
        return start is not None and issued >= _years(start, -JOB_AFTER_YEARS)

    keep = [
        ok(i, f, s)
        for i, f, s in zip(joined.issued, joined.job_filed, joined.start_date, strict=True)
    ]
    joined = joined[keep].drop_duplicates(["project_id", "dataset_key", "record_key"])
    return _links(joined, "certificate", 1.0, "matched", "issued")


# ---------------------------------------------------------------------------- land use


def name_score(a, b) -> float:
    a, b = keys.normalize_name(a), keys.normalize_name(b)
    if not a or not b:
        return 0.0
    return fuzz.token_set_ratio(a, b)


def landuse_by_lot(
    buildings: pd.DataFrame, landuse: pd.DataFrame, landuse_lots: pd.DataFrame
) -> pd.DataFrame:
    """Base tax lot through the land use tax-lot file, filed within 12 years before the start.
    0.9 when names score 85 or more, otherwise 0.7. Skips citywide and withdrawn applications
    and applications touching more than 50 lots."""
    lot_counts = landuse_lots.groupby("landuse_id").size()
    eligible = landuse[
        (landuse.borough.fillna("") != "Citywide")
        & ~landuse.status.str.startswith("Withdrawn")
        & (landuse.landuse_id.map(lot_counts).fillna(0) <= MAX_LOTS)
    ]
    lots = landuse_lots.merge(eligible, on="landuse_id")
    b = linkable(buildings).dropna(subset=["base_bbl"])
    joined = b.merge(lots, on="base_bbl", suffixes=("", "_lu"))
    keep = [
        within(f, s, LANDUSE_BEFORE_YEARS, 0)
        for f, s in zip(joined.filed, joined.start_date, strict=True)
    ]
    joined = joined[keep].copy()
    if joined.empty:
        return _empty()
    joined["name_score"] = [
        max(name_score(n, lu), name_score(a, lu))
        for n, a, lu in zip(joined.name, joined.address, joined.name_lu, strict=True)
    ]
    joined["link_score"] = joined.name_score.map(lambda s: 0.9 if s >= NAME_MATCH else 0.7)
    joined = joined.sort_values("link_score", ascending=False).drop_duplicates(
        ["project_id", "record_key"]
    )
    return _links(joined, "landuse_lot", "link_score", "base_bbl", "filed")


# ---------------------------------------------------------------------------- reviews


def review_by_number(
    landuse: pd.DataFrame, reviews: pd.DataFrame, accepted: pd.DataFrame
) -> pd.DataFrame:
    """The environmental review named on an accepted land use link."""
    lu_links = accepted[accepted.dataset_key == "landuse_projects"].merge(
        landuse[["record_key", "ceqr_number"]].dropna(), on="record_key"
    )
    joined = lu_links[["project_id", "building_id", "ceqr_number"]].merge(
        reviews, left_on="ceqr_number", right_on="ceqr"
    )
    joined = joined.drop_duplicates(["project_id", "record_key"])
    return _links(joined, "review_number", 1.0, "ceqr", "first_date")


def review_by_lot(
    buildings: pd.DataFrame, reviews: pd.DataFrame, review_lots: pd.DataFrame
) -> pd.DataFrame:
    """Base tax lot through review locations, first milestone within 12 years before start.
    0.9 when the review's name matches the project's name or address (85 or more), otherwise
    0.6. The name boost is the land use rule's, extended to reviews (DECISIONS.md, December 3,
    2026)."""
    lot_counts = review_lots.groupby("ceqr").size()
    small = review_lots[review_lots.ceqr.map(lot_counts) <= MAX_LOTS]
    lots = small.merge(reviews[~reviews.ended], on="ceqr")
    b = linkable(buildings).dropna(subset=["base_bbl"])
    joined = b.merge(lots, on="base_bbl", suffixes=("", "_r"))
    keep = [
        within(f, s, REVIEW_BEFORE_YEARS, 0)
        for f, s in zip(joined.first_date, joined.start_date, strict=True)
    ]
    joined = joined[keep].copy()
    if joined.empty:
        return _empty()
    joined["link_score"] = [
        0.9 if max(name_score(n, r), name_score(a, r)) >= NAME_MATCH else 0.6
        for n, a, r in zip(joined.name, joined.address, joined.name_r, strict=True)
    ]
    joined = joined.sort_values("link_score", ascending=False).drop_duplicates(
        ["project_id", "record_key"]
    )
    return _links(joined, "review_lot", "link_score", "base_bbl", "first_date")


def review_same_block(
    buildings: pd.DataFrame, reviews: pd.DataFrame, review_lots: pd.DataFrame
) -> pd.DataFrame:
    """A review led by the housing agency on the same tax block but another lot, first
    milestone within 12 years before the start, whose name matches the project's name or
    address at 90 or more. Lots are often merged or renumbered for a new building, so the lot
    a review names can differ from the building's. Score 0.7: always queued for a reviewer,
    never automatic (DECISIONS.md, December 10, 2026)."""
    lot_counts = review_lots.groupby("ceqr").size()
    small = review_lots[review_lots.ceqr.map(lot_counts) <= MAX_LOTS]
    led = reviews[~reviews.ended & reviews.lead_agency.fillna("").str.contains(keys.HOUSING_AGENCY)]
    lots = small.merge(led, on="ceqr").assign(block=lambda d: d.base_bbl.map(keys.block))
    b = linkable(buildings).dropna(subset=["base_bbl"])
    b = b.assign(block=b.base_bbl.map(keys.block)).dropna(subset=["block"])
    joined = b.merge(lots.dropna(subset=["block"]), on="block", suffixes=("", "_r"))
    joined = joined[joined.base_bbl != joined.base_bbl_r]
    keep = [
        within(f, s, REVIEW_BEFORE_YEARS, 0)
        for f, s in zip(joined.first_date, joined.start_date, strict=True)
    ]
    joined = joined[keep].copy()
    if joined.empty:
        return _empty()
    joined["name_score"] = [
        max(name_score(n, r), name_score(a, r))
        for n, a, r in zip(joined.name, joined.address, joined.name_r, strict=True)
    ]
    joined = joined[joined.name_score >= SAME_BLOCK_NAME_MATCH]
    joined = joined.drop_duplicates(["project_id", "record_key"])
    return _links(joined, "review_block", 0.7, "block", "first_date")


# ---------------------------------------------------------------------------- lotteries


def lottery(buildings: pd.DataFrame, lottery_buildings: pd.DataFrame) -> pd.DataFrame:
    """Tax lot or normalized address, with the lottery opening within 5 years after start.
    1.0 when the lottery's housing agency building id also names this building."""
    b = linkable(buildings)
    by_lot = b.dropna(subset=["base_bbl"]).merge(
        lottery_buildings.dropna(subset=["base_bbl"]), on="base_bbl", suffixes=("", "_l")
    )
    by_lot["matched"] = by_lot.base_bbl
    by_address = b.dropna(subset=["address_key"]).merge(
        lottery_buildings.dropna(subset=["address_key"]), on="address_key", suffixes=("", "_l")
    )
    by_address["matched"] = by_address.address_key
    joined = pd.concat([by_lot, by_address], ignore_index=True)
    keep = [
        within(o, s, 0, LOTTERY_AFTER_YEARS)
        for o, s in zip(joined.opened, joined.start_date, strict=True)
    ]
    joined = joined[keep].copy()
    if joined.empty:
        return _empty()
    joined["link_score"] = [
        1.0 if h and h == hb else 0.9
        for h, hb in zip(joined.hpd_building_id_l, joined.hpd_building_id, strict=True)
    ]
    joined = joined.sort_values("link_score", ascending=False).drop_duplicates(
        ["project_id", "record_key"]
    )
    return _links(joined, "lottery", "link_score", "matched", "opened")
