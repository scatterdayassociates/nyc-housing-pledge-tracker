"""One test per stage rule (build plan section 7)."""

from datetime import date

import pandas as pd

from pipeline.model import stages
from pipeline.model.milestones import MILESTONE_COLUMNS

AS_OF = date(2026, 12, 8)
PROJECT_LEVEL = {
    "first_public_trace", "review_filed", "landuse_filed", "landuse_certified",
    "landuse_approved",
}  # fmt: skip


def run(events, *, path="rezoning", channel="city_financed", start=date(2020, 1, 15),
        new_construction=True):  # fmt: skip
    """events: {milestone: date, or (date, is_estimated)} for project hpd-1 / building hpd-1-1."""
    rows = []
    for name, value in events.items():
        when, estimated = value if isinstance(value, tuple) else (value, False)
        building = None if name in PROJECT_LEVEL else "hpd-1-1"
        rows.append(("hpd-1", building, name, when, None, None, estimated))
    found = pd.DataFrame(rows, columns=MILESTONE_COLUMNS)
    projects = pd.DataFrame(
        [{"project_id": "hpd-1", "path": path, "channel": channel, "start_date": start,
          "is_new_construction": new_construction}]
    )  # fmt: skip
    buildings = pd.DataFrame(
        [{"building_id": "hpd-1-1", "project_id": "hpd-1",
          "is_new_construction": new_construction}]
    )  # fmt: skip
    return stages.build(found, projects, buildings, AS_OF)


def span(result, stage):
    rows = result.spans[result.spans.stage == stage]
    assert len(rows) <= 1, rows
    return None if rows.empty else rows.iloc[0]


def test_precertification_runs_from_the_earlier_filing_to_certification_on_rezonings():
    events = {
        "review_filed": date(2014, 3, 1),
        "landuse_filed": date(2014, 9, 1),
        "landuse_certified": date(2015, 3, 1),
    }
    s = span(run(events), "precertification")
    assert (s.entered_on, s.exited_on, s.days, s.is_open) == (
        date(2014, 3, 1), date(2015, 3, 1), 365, False,
    )  # fmt: skip
    assert s.building_id is None
    assert span(run(events, path="as_of_right"), "precertification") is None


def test_precertification_is_open_until_certified_unless_the_project_moved_on():
    s = span(run({"review_filed": date(2024, 3, 1)}, start=None), "precertification")
    assert s.is_open and s.exited_on is None and pd.isna(s.days)
    # Started without a certification date: the end is missing from the record, not pending.
    moved_on = run({"review_filed": date(2014, 3, 1), "started": date(2020, 1, 15)})
    assert span(moved_on, "precertification") is None


def test_formal_land_use_review_runs_from_certification_to_approval():
    events = {"landuse_certified": date(2015, 3, 2), "landuse_approved": date(2015, 9, 28)}
    s = span(run(events), "land_use_review")
    assert (s.entered_on, s.exited_on, s.days) == (date(2015, 3, 2), date(2015, 9, 28), 210)
    assert span(run(events, path="as_of_right"), "land_use_review") is None


def test_predevelopment_on_rezonings_runs_from_approval_to_start_for_city_financed_only():
    events = {"landuse_approved": date(2016, 1, 15), "started": date(2020, 1, 15)}
    s = span(run(events), "predevelopment")
    assert (s.entered_on, s.exited_on) == (date(2016, 1, 15), date(2020, 1, 15))
    assert span(run(events, channel="required_share"), "predevelopment") is None


def test_predevelopment_as_of_right_runs_from_the_first_public_record():
    events = {"first_public_trace": date(2017, 6, 1), "started": date(2020, 1, 15)}
    s = span(run(events, path="as_of_right"), "predevelopment")
    assert (s.entered_on, s.exited_on) == (date(2017, 6, 1), date(2020, 1, 15))
    # When the first public record is the start itself, there is no earlier record: no span.
    same_day = {"first_public_trace": date(2020, 1, 15), "started": date(2020, 1, 15)}
    assert span(run(same_day, path="as_of_right"), "predevelopment") is None


def test_predevelopment_uses_the_project_start_date():
    # A candidate project with no start date yet stays open in predevelopment.
    s = span(run({"landuse_approved": date(2025, 6, 1)}, start=None), "predevelopment")
    assert s.is_open


def test_permitting_runs_from_filing_to_first_permit_for_every_channel():
    events = {"nb_filed": date(2018, 1, 10), "first_permit": date(2019, 2, 14)}
    for channel in ("city_financed", "required_share"):
        s = span(run(events, channel=channel, path="as_of_right"), "permitting")
        assert (s.entered_on, s.exited_on, s.days) == (date(2018, 1, 10), date(2019, 2, 14), 400)
    # No permit date but already finished: a gap in the record, not an open span.
    gap = {"nb_filed": date(2018, 1, 10), "finished": date(2022, 1, 1)}
    assert span(run(gap, path="as_of_right"), "permitting") is None
    waiting = run({"nb_filed": date(2026, 1, 10)}, path="as_of_right")
    assert span(waiting, "permitting").is_open


def test_construction_starts_at_the_start_date_or_the_first_permit_by_channel():
    events = {
        "started": date(2020, 1, 15),
        "first_permit": date(2019, 6, 1),
        "finished": date(2022, 7, 15),
    }
    city = span(run(events, path="as_of_right"), "construction")
    assert city.entered_on == date(2020, 1, 15)
    required = span(run(events, path="as_of_right", channel="required_share"), "construction")
    assert required.entered_on == date(2019, 6, 1)
    unfinished = run({"started": date(2024, 1, 15)}, path="as_of_right")
    assert span(unfinished, "construction").is_open


def test_lease_up_is_estimated_when_occupied_is_and_open_while_the_estimate_is_ahead():
    done = run(
        {"finished": date(2024, 1, 1), "occupied": (date(2024, 7, 29), True)}, path="as_of_right"
    )
    s = span(done, "lease_up")
    assert (s.days, s.is_estimated, s.is_open) == (210, True, False)
    ahead = run(
        {"finished": date(2026, 9, 1), "occupied": (date(2027, 3, 30), True)}, path="as_of_right"
    )
    s = span(ahead, "lease_up")
    assert s.is_open and s.is_estimated and s.exited_on is None


def test_official_clock_covers_city_financed_homes_only():
    events = {"started": date(2020, 1, 15), "finished": date(2022, 7, 15)}
    s = span(run(events, path="as_of_right"), "official_clock")
    assert (s.days, s.building_id) == (912, "hpd-1-1")
    required = run(events, path="as_of_right", channel="required_share")
    assert span(required, "official_clock") is None


def test_real_clock_runs_from_the_projects_first_public_record_to_the_buildings_finish():
    events = {
        "first_public_trace": date(2014, 3, 1),
        "started": date(2020, 1, 15),
        "finished": date(2022, 7, 15),
        "occupied": (date(2023, 2, 10), True),
    }
    result = run(events, path="as_of_right", channel="required_share")
    s = span(result, "real_clock")
    assert (s.entered_on, s.exited_on, s.building_id) == (
        date(2014, 3, 1), date(2022, 7, 15), "hpd-1-1",
    )  # fmt: skip
    to_occupied = span(result, "real_clock_to_occupied")
    assert to_occupied.exited_on == date(2023, 2, 10) and to_occupied.is_estimated


def test_spans_that_end_before_they_begin_are_counted_not_written():
    result = run({"started": date(2022, 1, 15), "finished": date(2021, 7, 15)}, path="as_of_right")
    assert span(result, "official_clock") is None
    counts = dict(zip(result.out_of_order.stage, result.out_of_order.out_of_order, strict=True))
    assert counts["official_clock"] == 1 and counts["construction"] == 1


def test_preservation_projects_get_no_spans():
    events = {"started": date(2020, 1, 15), "finished": date(2021, 7, 15)}
    assert run(events, path="as_of_right", new_construction=False).spans.empty
