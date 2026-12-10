"""What linking implies: path, quality grades and candidate projects."""

from __future__ import annotations

import re
from datetime import date

import pandas as pd

from pipeline.linking import keys
from pipeline.linking.rules import LINK_COLUMNS, linkable
from pipeline.linking.sources import CERTIFICATE_DATASETS, JOB_DATASETS

GRADE_ORDER = {"A": 0, "B": 1, "C": 2}
CANDIDATE_SINCE = date(2014, 1, 1)
HOUSING_AGENCY = keys.HOUSING_AGENCY
# Words and housing agency program codes that mark preservation rather than new homes.
PRESERVATION = re.compile(
    r"REHAB|PRESERV|RENOVAT|MODERNIZ|\b(PPP|GHPP|HPO|LIHTC|PLP|ANCP|MOD)\b", re.I
)
ENDED_STATUSES = ("Withdrawn", "Terminated", "Record Closed")


def _present(value) -> bool:
    return value is not None and not pd.isna(value)


def grade_building(
    channel: str,
    start: date | None,
    job_filed: date | None,
    permit: date | None,
    certificate: date | None,
    completion: date | None,
    job_by_lot_only: bool = False,
) -> tuple[str, str]:
    """Quality grade and its reason in plain words.

    A: a start date, a new building job and a certificate, in order.
    B: one of them missing, or the job matched by tax lot only.
    C: dates out of order, or two or more missing.
    A certificate is only missing when the building is finished (decision D sets the order).
    """
    start, job_filed, permit, certificate, completion = (
        v if _present(v) else None for v in (start, job_filed, permit, certificate, completion)
    )
    missing = []
    if start is None:
        missing.append("no start date")
    if job_filed is None:
        missing.append("no new building job found")
    if certificate is None and completion is not None:
        missing.append("finished but no certificate of occupancy found")
    finished = min(d for d in (certificate, completion) if d) if certificate or completion else None

    problems = []
    if channel == "city_financed":
        if job_filed and start and job_filed > start:
            problems.append("job filed after the start date")
        if start and finished and start > finished:
            problems.append("finished before the start date")
    else:  # required_share and unknown: the start comes near completion, so check the permit
        if job_filed and permit and job_filed > permit:
            problems.append("permit before the job was filed")
        if permit and finished and permit > finished:
            problems.append("finished before the first permit")
    if job_filed and certificate and certificate < job_filed:
        problems.append("certificate before the job was filed")

    if problems:
        return "C", "; ".join(problems)
    if len(missing) >= 2:
        return "C", "; ".join(missing)
    if missing:
        return "B", missing[0]
    if job_by_lot_only:
        return "B", "job matched by tax lot only"
    return "A", "dates in order and nothing missing"


def building_grades(
    buildings: pd.DataFrame,
    projects: pd.DataFrame,
    links: pd.DataFrame,
    jobs: pd.DataFrame,
    certificates: pd.DataFrame,
) -> pd.DataFrame:
    """(building_id, quality_grade, grade_reason, job_filed, permit, certificate) for every
    linkable new construction building."""
    ok = links[links.status.isin(["auto", "accepted"])]
    job_links = ok[ok.dataset_key.isin(JOB_DATASETS)].merge(
        jobs[["dataset_key", "record_key", "filed", "permit"]], on=["dataset_key", "record_key"]
    )
    by_building = job_links.groupby("building_id").agg(
        job_filed=("filed", "min"),
        permit=("permit", "min"),
        lot_only=("method", lambda m: set(m) == {"nb_job_by_lot"}),
    )
    cert_links = ok[ok.dataset_key.isin(CERTIFICATE_DATASETS)].merge(
        certificates[["dataset_key", "record_key", "issued"]], on=["dataset_key", "record_key"]
    )
    first_cert = cert_links.groupby("building_id").issued.min()
    channel = dict(zip(projects.project_id, projects.channel, strict=True))
    b = linkable(buildings).join(by_building, on="building_id")
    b["certificate"] = b.building_id.map(first_cert)
    graded = [
        grade_building(
            channel.get(p, "unknown"), s, jf, pm, c, comp, bool(lo) if _present(lo) else False
        )
        for p, s, jf, pm, c, comp, lo in zip(
            b.project_id,
            b.start_date,
            b.job_filed,
            b.permit,
            b.certificate,
            b.completion_date,
            b.lot_only,
            strict=True,
        )  # fmt: skip
    ]
    return pd.DataFrame(
        {
            "building_id": b.building_id,
            "project_id": b.project_id,
            "quality_grade": [g for g, _ in graded],
            "grade_reason": [r for _, r in graded],
            "has_job": b.job_filed.notna(),
            "has_certificate": b.certificate.notna(),
        }
    )


def project_grades(grades: pd.DataFrame) -> pd.DataFrame:
    """A project's grade is its worst building's grade."""
    if grades.empty:
        return pd.DataFrame(columns=["quality_grade", "grade_reason"])
    worst = grades.assign(rank=grades.quality_grade.map(GRADE_ORDER)).sort_values(
        ["project_id", "rank"], ascending=[True, False]
    )
    return worst.drop_duplicates("project_id").set_index("project_id")[
        ["quality_grade", "grade_reason"]
    ]


def paths(projects: pd.DataFrame, links: pd.DataFrame, landuse: pd.DataFrame) -> pd.Series:
    """rezoning when an accepted land use link has a zoning map or text change."""
    ok = links[links.status.isin(["auto", "accepted"]) & (links.dataset_key == "landuse_projects")]
    rezoned = ok.merge(landuse[["record_key", "is_rezoning"]], on="record_key")
    rezoned_projects = set(rezoned[rezoned.is_rezoning].project_id)
    return projects.project_id.map(lambda p: "rezoning" if p in rezoned_projects else "as_of_right")


# ---------------------------------------------------------------------------- candidates


def _is_rehab(*texts) -> bool:
    return any(PRESERVATION.search(str(t)) for t in texts if isinstance(t, str))


def qualifying_landuse(landuse: pd.DataFrame, include_inclusionary: bool = True) -> pd.Series:
    """Land use applications the candidate rule watches (decision 1): filed by the housing
    agency or the Housing Development Corporation, led by the housing agency, or flagged for
    inclusionary housing."""
    agency = landuse.applicant.fillna("").str.contains(HOUSING_AGENCY) | landuse.lead_agency.eq(
        "HPD"
    )
    return (agency | landuse.mih.astype(bool)) if include_inclusionary else agency


def qualifying_reviews(reviews: pd.DataFrame) -> pd.Series:
    """Environmental reviews the candidate rule watches: led by the housing agency."""
    return reviews.lead_agency.fillna("").str.contains(HOUSING_AGENCY)


def visible_on(
    links: pd.DataFrame,
    landuse: pd.DataFrame,
    reviews: pd.DataFrame,
    channel_by_project: pd.Series | None = None,
) -> pd.Series:
    """The first day each project could be seen as a candidate of its own channel before it
    started: the earliest date of an accepted link (automatic or accepted by a reviewer) to a
    land use application or environmental review that the candidate rule watches. A
    city-financed project counts only records tied to the housing agency (filed by it or the
    Housing Development Corporation, or led by it): a private application flagged for
    inclusionary housing makes a required-share candidate, so a city-financed project seen
    only through one could not have been counted as city-financed before it started. The
    forecast counts a project as arriving here; a project with no such record arrives at its
    start. Indexed by project_id."""

    def keys(frame: pd.DataFrame, mask: pd.Series) -> set:
        return set(zip(frame.dataset_key[mask], frame.record_key[mask], strict=True))

    led = keys(reviews, qualifying_reviews(reviews))
    agency = keys(landuse, qualifying_landuse(landuse, include_inclusionary=False)) | led
    watched = keys(landuse, qualifying_landuse(landuse)) | led
    ok = links[links.status.isin(["auto", "accepted"])].dropna(subset=["source_date"])
    is_city = (
        ok.project_id.map(channel_by_project).eq("city_financed")
        if channel_by_project is not None
        else pd.Series(False, index=ok.index)
    )
    keep = [
        (d, r) in (agency if city else watched)
        for d, r, city in zip(ok.dataset_key, ok.record_key, is_city, strict=True)
    ]
    dated = ok[keep]
    if dated.empty:
        return pd.Series(dtype=object, name="visible_on")
    return dated.groupby("project_id").source_date.min().rename("visible_on")


def landuse_candidates(landuse: pd.DataFrame, linked_records: set[str]) -> pd.DataFrame:
    """Land use applications by the housing agency or Housing Development Corporation, or
    flagged for inclusionary housing, not linked to a housing agency project (decision 1)."""
    housing_agency = qualifying_landuse(landuse, include_inclusionary=False)
    latest = landuse[["filed", "certified", "approved", "completed"]].apply(
        lambda r: max((d for d in r if _present(d)), default=None), axis=1
    )
    keep = (
        (housing_agency | landuse.mih)
        & ~landuse.status.str.startswith(ENDED_STATUSES)
        & ~landuse.record_key.isin(linked_records)
        & latest.map(lambda d: _present(d) and d >= CANDIDATE_SINCE)
    )
    c = landuse[keep]
    homes = c.brief.map(keys.proposed_homes)
    city = housing_agency[keep]
    return pd.DataFrame(
        {
            "project_id": "zap-" + c.landuse_id,
            "name": c["name"],
            "borough": c.borough.map(keys.borough_code),
            "community_district": c.community_district.map(_district),
            "channel": city.map(lambda x: "city_financed" if x else "required_share"),
            "rule_id": city.map(lambda x: "city_financed_new" if x else "inclusionary_housing"),
            "path": c.is_rezoning.map(lambda r: "rezoning" if r else "as_of_right"),
            "is_new_construction": [
                not _is_rehab(n, b) for n, b in zip(c["name"], c.brief, strict=True)
            ],
            "total_homes": homes,
            "counted_homes": homes,
            "homes_are_estimated": True,
            "source": "candidate",
            "is_candidate": True,
            "record_key": c.record_key,
            "dataset_key": "landuse_projects",
            "source_date": c.filed,
            "ceqr_number": c.ceqr_number,
        }
    ).reset_index(drop=True)


def review_candidates(reviews: pd.DataFrame, linked_records: set[str]) -> pd.DataFrame:
    """Environmental reviews led by the housing agency with no accepted link to any project."""
    keep = (
        qualifying_reviews(reviews)
        & ~reviews.ended
        & ~reviews.record_key.isin(linked_records)
        & reviews.first_date.map(lambda d: _present(d) and d >= CANDIDATE_SINCE)
    )
    r = reviews[keep]
    homes = r.description.map(keys.proposed_homes)
    return pd.DataFrame(
        {
            "project_id": "ceqr-" + r.ceqr,
            "name": r["name"],
            "borough": r.borough.map(keys.borough_code),
            "community_district": None,
            "channel": "city_financed",
            "rule_id": "city_financed_new",
            "path": "unknown",
            "is_new_construction": [
                not _is_rehab(n, d) for n, d in zip(r["name"], r.description, strict=True)
            ],
            "total_homes": homes,
            "counted_homes": homes,
            "homes_are_estimated": True,
            "source": "candidate",
            "is_candidate": True,
            "record_key": r.record_key,
            "dataset_key": "review_projects",
            "source_date": r.first_date,
            "ceqr_number": r.ceqr,
        }
    ).reset_index(drop=True)


_ONE_LETTER = {"M": 1, "X": 2, "K": 3, "Q": 4, "R": 5}


def _district(value) -> int | None:
    """Land use district codes such as 'R03' (Staten Island 3) or 'K14'; the first one when
    several are listed."""
    match = re.match(r"^\s*([MXKQR])(\d{2})", str(value or "").upper())
    if not match or not 1 <= int(match.group(2)) <= 18:
        return None
    return _ONE_LETTER[match.group(1)] * 100 + int(match.group(2))


def candidate_self_links(candidates: pd.DataFrame) -> pd.DataFrame:
    """Each candidate is linked to the record it came from."""
    return pd.DataFrame(
        {
            "project_id": candidates.project_id,
            "building_id": None,
            "dataset_key": candidates.dataset_key,
            "record_key": candidates.record_key,
            "method": "candidate_source",
            "score": 1.0,
            "matched_on": candidates.project_id,
            "source_date": candidates.source_date,
        }
    )[LINK_COLUMNS]
