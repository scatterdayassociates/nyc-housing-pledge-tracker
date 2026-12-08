"""Stage spans from milestones (build plan section 7).

A span begins at its first milestone and ends at its last. It is open when it has begun and
not ended, unless a later milestone shows the project already moved on: then the end date is
simply missing from the record and no span is written. A span that ends before it begins is
a date-order problem: it is counted, not written.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd

SPAN_COLUMNS = [
    "project_id", "building_id", "stage", "entered_on", "exited_on", "is_open", "is_estimated",
    "days",
]  # fmt: skip


@dataclass(frozen=True)
class Stage:
    key: str
    level: str  # "project" or "building"
    begins: tuple[str, ...]  # the earliest of these milestones
    ends: str
    paths: frozenset[str] | None = None  # None: every path
    channels: frozenset[str] | None = None  # None: every channel except unknown
    moved_on: tuple[str, ...] = ()  # later milestones that close the question without an end
    needs_earlier_record: bool = False  # a zero-length span means no earlier record; skip it


REZONING = frozenset({"rezoning"})
AS_OF_RIGHT = frozenset({"as_of_right"})
CITY = frozenset({"city_financed"})
REQUIRED = frozenset({"required_share"})

STAGES: tuple[Stage, ...] = (
    Stage("precertification", "project", ("review_filed", "landuse_filed"), "landuse_certified",
          paths=REZONING, moved_on=("landuse_approved", "started")),
    Stage("land_use_review", "project", ("landuse_certified",), "landuse_approved",
          paths=REZONING, moved_on=("started",)),
    Stage("predevelopment", "project", ("landuse_approved",), "started",
          paths=REZONING, channels=CITY),
    # On the as-of-right path predevelopment runs from the first public record. When that
    # record is the start itself there is no earlier record, and no span.
    Stage("predevelopment", "project", ("first_public_trace",), "started",
          paths=AS_OF_RIGHT, channels=CITY, needs_earlier_record=True),
    Stage("permitting", "building", ("nb_filed",), "first_permit", moved_on=("finished",)),
    Stage("construction", "building", ("started",), "finished", channels=CITY),
    Stage("construction", "building", ("first_permit",), "finished", channels=REQUIRED),
    Stage("lease_up", "building", ("finished",), "occupied"),
    # Decision D: the official clock covers city-financed homes only. A required-share start
    # is the notice of intent to market, which often comes after the building is finished.
    Stage("official_clock", "building", ("started",), "finished", channels=CITY),
    Stage("real_clock", "building", ("first_public_trace",), "finished"),
    Stage("real_clock_to_occupied", "building", ("first_public_trace",), "occupied"),
)  # fmt: skip

PROJECT_MILESTONES = (
    "first_public_trace", "review_filed", "landuse_filed", "landuse_certified",
    "landuse_approved",
)  # fmt: skip
BUILDING_MILESTONES = (
    "started", "nb_filed", "first_permit", "finished", "final_certificate", "lottery_opened",
    "occupied",
)  # fmt: skip


def _wide(milestones: pd.DataFrame, key: str, names: tuple[str, ...]) -> pd.DataFrame:
    """One row per key with a date column per milestone and an `<name>_estimated` flag."""
    m = milestones[milestones.milestone.isin(names)].dropna(subset=[key])
    m = m.sort_values([key, "milestone", "occurred_on"]).drop_duplicates([key, "milestone"])
    dates = m.pivot(index=key, columns="milestone", values="occurred_on")
    flags = m.pivot(index=key, columns="milestone", values="is_estimated")
    flags.columns = [f"{c}_estimated" for c in flags.columns]
    wide = dates.join(flags)
    for name in names:
        if name not in wide:
            wide[name] = None
            wide[f"{name}_estimated"] = False
    return wide.reset_index()


def frames(
    milestones: pd.DataFrame, projects: pd.DataFrame, buildings: pd.DataFrame
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(project rows, building rows), each carrying path and channel. Project rows take the
    project's start date as `started`; building rows carry the project milestones too."""
    project_level = milestones[milestones.building_id.isna()]
    by_project = _wide(project_level, "project_id", PROJECT_MILESTONES)
    p = projects[["project_id", "path", "channel", "start_date"]].merge(
        by_project, on="project_id", how="left"
    )
    p["started"] = p.start_date
    p["started_estimated"] = False
    p = p.drop(columns="start_date")

    building_level = milestones[milestones.building_id.notna()]
    by_building = _wide(building_level, "building_id", BUILDING_MILESTONES)
    b = buildings[["building_id", "project_id"]].merge(by_building, on="building_id", how="left")
    project_columns = ["project_id", "path", "channel"] + [
        c for name in PROJECT_MILESTONES for c in (name, f"{name}_estimated")
    ]
    b = b.merge(p[project_columns], on="project_id", how="left")
    return p, b


def _date(value) -> date | None:
    if value is None or (not isinstance(value, date) and pd.isna(value)):
        return None
    return value.date() if isinstance(value, pd.Timestamp) else value


def _flag(row, name: str) -> bool:
    value = row.get(f"{name}_estimated")
    return bool(value) if value is not None and not pd.isna(value) else False


@dataclass
class SpanResult:
    spans: pd.DataFrame
    out_of_order: pd.DataFrame  # stage, count


def spans_for(stage: Stage, rows: pd.DataFrame, as_of: date) -> tuple[list[dict], int]:
    out, bad = [], 0
    for row in rows.to_dict("records"):
        if stage.paths is not None and row["path"] not in stage.paths:
            continue
        channels = stage.channels or frozenset({"city_financed", "required_share"})
        if row["channel"] not in channels:
            continue
        starts = [(d, n) for n in stage.begins if (d := _date(row.get(n))) is not None]
        if not starts:
            continue
        entered, began_with = min(starts)
        exited = _date(row.get(stage.ends))
        estimated = _flag(row, began_with) or (exited is not None and _flag(row, stage.ends))
        if exited is None:
            if any(_date(row.get(n)) is not None for n in stage.moved_on):
                continue
            is_open = True
        elif exited > as_of:  # an estimated end still in the future
            exited, is_open = None, True
        else:
            is_open = False
        if exited is not None:
            if exited < entered:
                bad += 1
                continue
            if stage.needs_earlier_record and exited == entered:
                continue
        out.append(
            {
                "project_id": row["project_id"],
                "building_id": row.get("building_id") if stage.level == "building" else None,
                "stage": stage.key,
                "entered_on": entered,
                "exited_on": exited,
                "is_open": is_open,
                "is_estimated": bool(estimated),
                "days": (exited - entered).days if exited is not None else None,
            }
        )
    return out, bad


def build(
    milestones: pd.DataFrame, projects: pd.DataFrame, buildings: pd.DataFrame, as_of: date
) -> SpanResult:
    """Spans for new construction only: the pledge counts new homes, and preservation work
    has no lease-up or new building stages."""
    projects = projects[projects.is_new_construction.astype(bool)]
    buildings = buildings[
        buildings.is_new_construction.astype(bool)
        & buildings.project_id.isin(set(projects.project_id))
    ]
    project_rows, building_rows = frames(milestones, projects, buildings)
    spans, problems = [], {}
    for stage in STAGES:
        rows = project_rows if stage.level == "project" else building_rows
        found, bad = spans_for(stage, rows, as_of)
        spans.extend(found)
        problems[stage.key] = problems.get(stage.key, 0) + bad
    out = pd.DataFrame(spans, columns=SPAN_COLUMNS)
    out = out.sort_values(["project_id", "stage", "building_id", "entered_on"], na_position="first")
    out_of_order = pd.DataFrame(
        sorted(problems.items()), columns=["stage", "out_of_order"]
    )  # fmt: skip
    return SpanResult(out.reset_index(drop=True), out_of_order)
