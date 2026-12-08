"""Dated milestones for each project and building (build plan section 7).

Every milestone comes from an accepted link (automatic, or accepted by a reviewer; decision E),
except `started` and the completion half of `finished`, which come from the housing agency's
production data itself. Building-level milestones carry building_id; project-level ones do not.
"""

from __future__ import annotations

from datetime import date, timedelta

import pandas as pd

MILESTONE_COLUMNS = [
    "project_id", "building_id", "milestone", "occurred_on", "dataset_key", "record_key",
    "is_estimated",
]  # fmt: skip
JOB_DATASETS = {"housing_database", "dob_now_filings", "dob_legacy_filings"}
CERTIFICATE_DATASETS = {"dob_now_certificates", "dob_legacy_certificates"}
PRODUCTION_BUILDINGS = "hpd_production_buildings"
FILLED = "All Units Filled"
# Decision 4: occupied is finished plus 210 days, labeled estimated, until at least 30 fills
# are observed; then our own observed median replaces the 210.
DEFAULT_FILL_DAYS = 210
MIN_OBSERVED_FILLS = 30


def _rows(frame: pd.DataFrame, milestone: str, date_column: str, *, estimated=False):
    out = pd.DataFrame(
        {
            "project_id": frame.project_id,
            "building_id": frame.building_id if "building_id" in frame else None,
            "milestone": milestone,
            "occurred_on": frame[date_column],
            "dataset_key": frame.dataset_key if "dataset_key" in frame else None,
            "record_key": frame.record_key if "record_key" in frame else None,
            "is_estimated": estimated,
        }
    )
    return out.dropna(subset=["occurred_on"])[MILESTONE_COLUMNS]


def _earliest(frame: pd.DataFrame, by: str, date_column: str) -> pd.DataFrame:
    """The row with the earliest date per group; ties go to the lowest record key."""
    frame = frame.dropna(subset=[date_column])
    frame = frame.sort_values([by, date_column, "dataset_key", "record_key"])
    return frame.drop_duplicates(by, keep="first")


def accepted_links(links: pd.DataFrame) -> pd.DataFrame:
    return links[links.status.isin(["auto", "accepted"])]


# ----------------------------------------------------------------------- building level


def started(buildings: pd.DataFrame) -> pd.DataFrame:
    """The production data's project start date, for every housing agency building."""
    b = buildings.assign(dataset_key=PRODUCTION_BUILDINGS, record_key=None)
    return _rows(b, "started", "start_date")


def built_jobs(
    links: pd.DataFrame,
    jobs: pd.DataFrame,
    finished: pd.DataFrame | None = None,
    certificate_jobs: pd.DataFrame | None = None,
    as_of: date | None = None,
) -> pd.DataFrame:
    """The new building job that produced each building, one row per building with the job's
    earliest filing and permit dates across its records in all three job sources.

    A building can have several accepted jobs: an earlier attempt that stalled, then a refiling.
    The built job is the one named on the building's first certificate of occupancy; otherwise
    the latest job filed by the time the building finished (or by today), not withdrawn,
    preferring jobs with a permit; otherwise the earliest job.
    """
    linked = accepted_links(links)
    linked = linked[linked.dataset_key.isin(JOB_DATASETS) & linked.building_id.notna()]
    merged = linked[["project_id", "building_id", "dataset_key", "record_key"]].merge(
        jobs[["dataset_key", "record_key", "job_number", "filed", "permit", "withdrawn"]],
        on=["dataset_key", "record_key"],
    )
    if merged.empty:
        return pd.DataFrame(
            columns=["project_id", "building_id", "job_number", "filed", "filed_dataset",
                     "filed_record", "permit", "permit_dataset", "permit_record"]
        )  # fmt: skip
    ends = {} if finished is None else dict(zip(finished.building_id, finished.occurred_on,
                                                strict=True))  # fmt: skip
    named = (
        {}
        if certificate_jobs is None
        else dict(zip(certificate_jobs.building_id, certificate_jobs.job_number, strict=True))
    )
    rows = []
    for (project_id, building_id), group in merged.groupby(["project_id", "building_id"]):
        per_job = []
        for job_number, records in group.groupby("job_number"):
            filed = _earliest(records.assign(_d=records.filed), "job_number", "_d")
            permit = _earliest(records.assign(_d=records.permit), "job_number", "_d")
            per_job.append(
                {
                    "job_number": job_number,
                    "filed": filed._d.iloc[0] if len(filed) else None,
                    "filed_dataset": filed.dataset_key.iloc[0] if len(filed) else None,
                    "filed_record": filed.record_key.iloc[0] if len(filed) else None,
                    "permit": permit._d.iloc[0] if len(permit) else None,
                    "permit_dataset": permit.dataset_key.iloc[0] if len(permit) else None,
                    "permit_record": permit.record_key.iloc[0] if len(permit) else None,
                    "withdrawn": bool(records.withdrawn.fillna(False).astype(bool).all()),
                }
            )
        chosen = next((j for j in per_job if j["job_number"] == named.get(building_id)), None)
        if chosen is None:
            limit = ends.get(building_id) or as_of or date.max
            eligible = [
                j for j in per_job
                if not j["withdrawn"] and j["filed"] is not None and j["filed"] <= limit
            ]  # fmt: skip
            permitted = [j for j in eligible if j["permit"] is not None]
            pool = permitted or eligible
            if pool:
                chosen = max(pool, key=lambda j: (j["filed"], j["job_number"]))
            else:
                dated = [j for j in per_job if j["filed"] is not None] or per_job
                chosen = min(dated, key=lambda j: (j["filed"] or date.max, j["job_number"]))
        rows.append({"project_id": project_id, "building_id": building_id, **chosen})
    return pd.DataFrame(rows)


def job_milestones(
    links: pd.DataFrame,
    jobs: pd.DataFrame,
    finished: pd.DataFrame | None = None,
    certificate_jobs: pd.DataFrame | None = None,
    as_of: date | None = None,
) -> pd.DataFrame:
    """nb_filed and first_permit from the job that produced the building (see built_jobs)."""
    built = built_jobs(links, jobs, finished, certificate_jobs, as_of)
    filed = built.rename(
        columns={"filed_dataset": "dataset_key", "filed_record": "record_key"}
    )  # fmt: skip
    permit = built.rename(
        columns={"permit_dataset": "dataset_key", "permit_record": "record_key"}
    )  # fmt: skip
    return pd.concat(
        [_rows(filed, "nb_filed", "filed"), _rows(permit, "first_permit", "permit")],
        ignore_index=True,
    )


def first_certificate_jobs(
    links: pd.DataFrame, certificates: pd.DataFrame
) -> pd.DataFrame:  # fmt: skip
    """(building_id, job_number) of each building's first accepted certificate of occupancy."""
    linked = accepted_links(links)
    linked = linked[linked.dataset_key.isin(CERTIFICATE_DATASETS) & linked.building_id.notna()]
    certs = linked[["building_id", "dataset_key", "record_key"]].merge(
        certificates[["dataset_key", "record_key", "issued", "job_number"]],
        on=["dataset_key", "record_key"],
    )
    first = _earliest(certs.dropna(subset=["job_number"]), "building_id", "issued")
    return first[["building_id", "job_number"]]


def certificate_milestones(
    buildings: pd.DataFrame, links: pd.DataFrame, certificates: pd.DataFrame
) -> pd.DataFrame:
    """finished: the earlier of the first certificate of occupancy (temporary or final) and the
    housing agency's building completion date. final_certificate: the first final certificate.
    On the same day the certificate is the source shown."""
    linked = accepted_links(links)
    linked = linked[linked.dataset_key.isin(CERTIFICATE_DATASETS) & linked.building_id.notna()]
    certs = linked[["project_id", "building_id", "dataset_key", "record_key"]].merge(
        certificates[["dataset_key", "record_key", "issued", "is_final"]],
        on=["dataset_key", "record_key"],
    )
    first_cert = _earliest(certs, "building_id", "issued").rename(columns={"issued": "on"})
    completed = buildings.dropna(subset=["completion_date"]).assign(
        dataset_key=PRODUCTION_BUILDINGS, record_key=None
    )[["project_id", "building_id", "dataset_key", "record_key", "completion_date"]]
    completed = completed.rename(columns={"completion_date": "on"})
    both = pd.concat(
        [first_cert[completed.columns].assign(order=0), completed.assign(order=1)],
        ignore_index=True,
    )
    both = both.sort_values(["building_id", "on", "order"]).drop_duplicates("building_id")
    final = _earliest(certs[certs.is_final], "building_id", "issued")
    return pd.concat(
        [_rows(both, "finished", "on"), _rows(final, "final_certificate", "issued")],
        ignore_index=True,
    )


def lottery_opened(links: pd.DataFrame, lottery_buildings: pd.DataFrame) -> pd.DataFrame:
    linked = accepted_links(links)
    linked = linked[(linked.dataset_key == "lottery_buildings") & linked.building_id.notna()]
    merged = linked[["project_id", "building_id", "dataset_key", "record_key"]].merge(
        lottery_buildings[["record_key", "opened"]], on="record_key"
    )
    return _rows(_earliest(merged, "building_id", "opened"), "lottery_opened", "opened")


def observed_fills(history: pd.DataFrame) -> pd.DataFrame:
    """(lottery_id, record_key, filled_on): the first snapshot in which a lottery shows "All
    Units Filled" after an earlier snapshot that did not. A lottery already filled when first
    seen has no observed date. history: record_key, changed_at, lottery_id, lottery_status."""
    if history.empty:
        return pd.DataFrame(columns=["lottery_id", "record_key", "filled_on"])
    h = history.sort_values(["record_key", "changed_at"]).copy()
    h["filled"] = h.lottery_status == FILLED
    h["was_filled"] = h.groupby("record_key").filled.shift(1)
    turned = h[h.filled & (h.was_filled == False)]  # noqa: E712 (first snapshots are NaN)
    turned = turned.drop_duplicates("record_key", keep="first")
    return pd.DataFrame(
        {
            "lottery_id": turned.lottery_id,
            "record_key": turned.record_key,
            "filled_on": [pd.Timestamp(t).date() for t in turned.changed_at],
        }
    ).reset_index(drop=True)


def fill_days(fills_with_finished: pd.Series) -> int:
    """Days from finished to occupied: our observed median once there are enough fills."""
    observed = fills_with_finished.dropna()
    if len(observed) >= MIN_OBSERVED_FILLS:
        return int(observed.median())
    return DEFAULT_FILL_DAYS


def occupied(
    finished: pd.DataFrame,
    buildings: pd.DataFrame,
    links: pd.DataFrame,
    lottery_buildings: pd.DataFrame,
    fills: pd.DataFrame,
) -> pd.DataFrame:
    """The observed fill date of a building's lottery when we saw it change; otherwise finished
    plus the fill time, labeled estimated. New construction buildings only."""
    new = set(buildings[buildings.is_new_construction].building_id)
    done = finished[finished.building_id.isin(new)][["project_id", "building_id", "occurred_on"]]
    linked = accepted_links(links)
    linked = linked[linked.dataset_key == "lottery_buildings"][["building_id", "record_key"]]
    seen = (
        linked.merge(lottery_buildings[["record_key", "lottery_id"]], on="record_key").merge(
            fills.rename(columns={"record_key": "lottery_record_key"}), on="lottery_id"
        )  # fmt: skip
    )
    seen = seen.sort_values(["building_id", "filled_on"]).drop_duplicates("building_id")
    seen = seen.merge(done.rename(columns={"occurred_on": "finished_on"}), on="building_id")
    days = fill_days(
        pd.Series([(f - d).days for f, d in zip(seen.filled_on, seen.finished_on, strict=True)])
    )
    observed = pd.DataFrame(
        {
            "project_id": seen.project_id,
            "building_id": seen.building_id,
            "dataset_key": "lotteries",
            "record_key": seen.lottery_record_key,
            "on": seen.filled_on,
        }
    )
    rest = done[~done.building_id.isin(set(observed.building_id))]
    estimated = rest.assign(
        on=[d + timedelta(days=days) for d in rest.occurred_on], dataset_key=None, record_key=None
    )
    return pd.concat(
        [_rows(observed, "occupied", "on"), _rows(estimated, "occupied", "on", estimated=True)],
        ignore_index=True,
    )


# ------------------------------------------------------------------------ project level


def review_filed(links: pd.DataFrame, reviews: pd.DataFrame) -> pd.DataFrame:
    linked = accepted_links(links)
    linked = linked[linked.dataset_key == "review_projects"]
    merged = linked[["project_id", "dataset_key", "record_key"]].merge(
        reviews[["record_key", "first_date"]], on="record_key"
    )
    return _rows(_earliest(merged, "project_id", "first_date"), "review_filed", "first_date")


def landuse_milestones(
    projects: pd.DataFrame, links: pd.DataFrame, landuse: pd.DataFrame
) -> pd.DataFrame:
    """landuse_filed, landuse_certified and landuse_approved from one application per project:
    on the rezoning path a rezoning application (zoning map or text action) is preferred, then
    a completed one, then the earliest. Approved is the approval date, or the completion date
    of a completed application when no approval date is published."""
    linked = accepted_links(links)
    linked = linked[linked.dataset_key == "landuse_projects"]
    merged = (
        linked[["project_id", "dataset_key", "record_key"]]
        .drop_duplicates()
        .merge(landuse, on=["dataset_key", "record_key"])
        .merge(projects[["project_id", "path"]], on="project_id")
    )
    if merged.empty:
        return pd.DataFrame(columns=MILESTONE_COLUMNS)
    merged["approved_on"] = merged.approved.where(
        merged.approved.notna(), merged.completed.where(merged.status == "Complete")
    )
    merged["prefer_rezoning"] = ~((merged.path == "rezoning") & merged.is_rezoning.astype(bool))
    merged["prefer_complete"] = merged.status != "Complete"
    merged["sort_date"] = merged.app_filed.where(merged.app_filed.notna(), merged.filed)
    merged["sort_date"] = merged.sort_date.where(merged.sort_date.notna(), date.max)
    chosen = merged.sort_values(
        ["project_id", "prefer_rezoning", "prefer_complete", "sort_date", "record_key"]
    ).drop_duplicates("project_id")
    return pd.concat(
        [
            _rows(chosen, "landuse_filed", "app_filed"),
            _rows(chosen, "landuse_certified", "certified"),
            _rows(chosen, "landuse_approved", "approved_on"),
        ],
        ignore_index=True,
    )


def first_public_trace(milestones: pd.DataFrame, links: pd.DataFrame | None = None) -> pd.DataFrame:
    """The earliest dated record of any kind for the project: every milestone and every
    accepted link's own date, so an earlier job that stalled still counts. Estimated dates
    never count."""
    real = milestones[~milestones.is_estimated.astype(bool)][
        ["project_id", "occurred_on", "dataset_key", "record_key"]
    ]
    parts = [real]
    if links is not None and "source_date" in links:
        linked = accepted_links(links).dropna(subset=["source_date"])
        parts.append(
            linked[["project_id", "source_date", "dataset_key", "record_key"]].rename(
                columns={"source_date": "occurred_on"}
            )
        )
    every = pd.concat(parts, ignore_index=True)
    first = _earliest(every, "project_id", "occurred_on")
    out = first.assign(milestone="first_public_trace", building_id=None, is_estimated=False)
    return out[MILESTONE_COLUMNS]


# ------------------------------------------------------------------------------- build


def build(
    projects: pd.DataFrame,
    buildings: pd.DataFrame,
    links: pd.DataFrame,
    jobs: pd.DataFrame,
    certificates: pd.DataFrame,
    landuse: pd.DataFrame,
    reviews: pd.DataFrame,
    lottery_buildings: pd.DataFrame,
    lottery_history: pd.DataFrame,
    as_of: date | None = None,
) -> pd.DataFrame:
    certs = certificate_milestones(buildings, links, certificates)
    finished = certs[certs.milestone == "finished"]
    parts = [
        started(buildings),
        job_milestones(links, jobs, finished, first_certificate_jobs(links, certificates), as_of),
        certs,
        lottery_opened(links, lottery_buildings),
        occupied(finished, buildings, links, lottery_buildings, observed_fills(lottery_history)),
        review_filed(links, reviews),
        landuse_milestones(projects, links, landuse),
    ]
    parts = [p for p in parts if not p.empty]
    out = pd.concat(parts, ignore_index=True)
    out = pd.concat([out, first_public_trace(out, links)], ignore_index=True)
    out["is_estimated"] = out.is_estimated.astype(bool)
    return out.sort_values(
        ["project_id", "building_id", "milestone", "occurred_on"], na_position="first"
    ).reset_index(drop=True)[MILESTONE_COLUMNS]
