"""One test per milestone rule (build plan section 7)."""

from datetime import UTC, date, datetime, timedelta

import pandas as pd

from pipeline.model import milestones as ms


def buildings(*rows):
    base = {
        "building_id": "hpd-100-1",
        "project_id": "hpd-100",
        "start_date": date(2020, 1, 15),
        "completion_date": None,
        "is_new_construction": True,
    }
    return pd.DataFrame([{**base, **r} for r in rows] or [base])


def links(*rows):
    base = {"project_id": "hpd-100", "building_id": "hpd-100-1", "status": "auto"}
    return pd.DataFrame([{**base, **r} for r in rows])


def jobs(*rows):
    base = {"dataset_key": "dob_now_filings", "job_number": "B1", "filed": None, "permit": None,
            "withdrawn": False}  # fmt: skip
    return pd.DataFrame([{**base, **r} for r in rows])


def certificates(*rows):
    base = {"dataset_key": "dob_now_certificates", "is_final": False}
    return pd.DataFrame([{**base, **r} for r in rows])


def dates_of(frame, milestone):
    return dict(
        zip(
            frame[frame.milestone == milestone].building_id.fillna(
                frame[frame.milestone == milestone].project_id
            ),
            frame[frame.milestone == milestone].occurred_on,
            strict=True,
        )
    )


def test_started_comes_from_the_production_start_date():
    out = ms.started(buildings({}, {"building_id": "hpd-100-2", "start_date": None}))
    assert list(out.building_id) == ["hpd-100-1"]
    assert out.occurred_on.iloc[0] == date(2020, 1, 15)
    assert out.dataset_key.iloc[0] == "hpd_production_buildings"


def test_job_milestones_take_one_jobs_earliest_dates_across_its_sources_accepted_only():
    found = links(
        {"dataset_key": "housing_database", "record_key": "hdb-1", "method": "housing_database_id"},
        {"dataset_key": "dob_now_filings", "record_key": "now-1", "method": "job_number"},
        {"dataset_key": "dob_legacy_filings", "record_key": "old-1", "method": "nb_job_by_lot",
         "status": "queued"},
        {"dataset_key": "dob_legacy_filings", "record_key": "old-2", "method": "nb_job_by_bin",
         "status": "rejected"},
    )  # fmt: skip
    table = jobs(
        {"dataset_key": "housing_database", "record_key": "hdb-1", "job_number": "B1",
         "filed": date(2018, 5, 1), "permit": date(2019, 3, 1)},
        {"dataset_key": "dob_now_filings", "record_key": "now-1", "job_number": "B1",
         "filed": date(2018, 4, 2), "permit": None},
        {"dataset_key": "dob_legacy_filings", "record_key": "old-1", "job_number": "J7",
         "filed": date(2019, 1, 1), "permit": date(2019, 2, 1)},
        {"dataset_key": "dob_legacy_filings", "record_key": "old-2", "job_number": "J8",
         "filed": date(2019, 1, 1), "permit": date(2019, 2, 1)},
    )  # fmt: skip
    out = ms.job_milestones(found, table)
    filed = out[out.milestone == "nb_filed"].iloc[0]
    assert (filed.occurred_on, filed.record_key) == (date(2018, 4, 2), "now-1")
    permit = out[out.milestone == "first_permit"].iloc[0]
    assert (permit.occurred_on, permit.record_key) == (date(2019, 3, 1), "hdb-1")


def stalled_and_refiled():
    """A job filed in 2007 that stalled, and the 2013 refiling that was built (hpd-49709)."""
    found = links(
        {"dataset_key": "housing_database", "record_key": "old", "method": "nb_job_by_bin"},
        {"dataset_key": "housing_database", "record_key": "new", "method": "nb_job_by_bin"},
        {"dataset_key": "housing_database", "record_key": "late", "method": "nb_job_by_bin"},
    )
    table = jobs(
        {"dataset_key": "housing_database", "record_key": "old", "job_number": "104869108",
         "filed": date(2007, 8, 14), "permit": date(2008, 6, 27)},
        {"dataset_key": "housing_database", "record_key": "new", "job_number": "121331120",
         "filed": date(2013, 4, 4), "permit": date(2014, 9, 30)},
        {"dataset_key": "housing_database", "record_key": "late", "job_number": "140000001",
         "filed": date(2016, 2, 1), "permit": None},
    )  # fmt: skip
    finished = pd.DataFrame(
        {"project_id": ["hpd-100"], "building_id": ["hpd-100-1"],
         "occurred_on": [date(2015, 11, 30)]}
    )  # fmt: skip
    return found, table, finished


def test_the_built_job_is_the_latest_permitted_job_filed_before_the_building_finished():
    found, table, finished = stalled_and_refiled()
    out = ms.job_milestones(found, table, finished)
    assert dates_of(out, "nb_filed") == {"hpd-100-1": date(2013, 4, 4)}
    assert dates_of(out, "first_permit") == {"hpd-100-1": date(2014, 9, 30)}
    # Withdrawn jobs are passed over.
    table.loc[table.record_key == "new", "withdrawn"] = True
    out = ms.job_milestones(found, table, finished)
    assert dates_of(out, "nb_filed") == {"hpd-100-1": date(2007, 8, 14)}


def test_the_job_named_on_the_first_certificate_is_the_built_job():
    found, table, finished = stalled_and_refiled()
    named = pd.DataFrame({"building_id": ["hpd-100-1"], "job_number": ["104869108"]})
    out = ms.job_milestones(found, table, finished, named)
    assert dates_of(out, "first_permit") == {"hpd-100-1": date(2008, 6, 27)}


def test_unfinished_buildings_use_the_latest_job_filed_by_today():
    found, table, _ = stalled_and_refiled()
    out = ms.job_milestones(found, table, None, None, as_of=date(2026, 12, 8))
    assert dates_of(out, "first_permit") == {"hpd-100-1": date(2014, 9, 30)}  # permitted first
    table["permit"] = None
    out = ms.job_milestones(found, table, None, None, as_of=date(2026, 12, 8))
    assert dates_of(out, "nb_filed") == {"hpd-100-1": date(2016, 2, 1)}


def test_first_certificate_jobs_name_the_job_on_the_earliest_certificate():
    found = links(
        {"dataset_key": "dob_now_certificates", "record_key": "c1", "method": "certificate"},
        {"dataset_key": "dob_now_certificates", "record_key": "c2", "method": "certificate"},
    )
    certs = certificates(
        {"record_key": "c1", "issued": date(2016, 1, 1), "job_number": "121331120"},
        {"record_key": "c2", "issued": date(2015, 11, 30), "job_number": "104869108"},
    )
    out = ms.first_certificate_jobs(found, certs)
    assert list(out.job_number) == ["104869108"]


def test_finished_is_the_earlier_of_first_certificate_and_completion():
    found = links(
        {"dataset_key": "dob_now_certificates", "record_key": "tco", "method": "certificate"},
        {"dataset_key": "dob_now_certificates", "record_key": "co", "method": "certificate"},
    )
    certs = certificates(
        {"record_key": "tco", "issued": date(2022, 3, 1)},
        {"record_key": "co", "issued": date(2023, 9, 1), "is_final": True},
    )
    # Certificate first.
    out = ms.certificate_milestones(buildings({"completion_date": date(2022, 6, 30)}), found, certs)
    assert dates_of(out, "finished") == {"hpd-100-1": date(2022, 3, 1)}
    assert out[out.milestone == "finished"].record_key.iloc[0] == "tco"
    assert dates_of(out, "final_certificate") == {"hpd-100-1": date(2023, 9, 1)}
    # Completion date first.
    out = ms.certificate_milestones(
        buildings({"completion_date": date(2021, 12, 31)}), found, certs
    )
    assert dates_of(out, "finished") == {"hpd-100-1": date(2021, 12, 31)}
    assert out[out.milestone == "finished"].dataset_key.iloc[0] == "hpd_production_buildings"
    # Same day: the certificate is the source shown.
    out = ms.certificate_milestones(buildings({"completion_date": date(2022, 3, 1)}), found, certs)
    assert out[out.milestone == "finished"].record_key.iloc[0] == "tco"


def test_finished_without_a_certificate_uses_completion_and_nothing_without_either():
    out = ms.certificate_milestones(
        buildings({"completion_date": date(2021, 12, 31)}, {"building_id": "hpd-100-2"}),
        links({"dataset_key": "x", "record_key": "x", "method": "x"}),
        certificates({"record_key": "unused", "issued": date(2020, 1, 1)}),
    )
    assert dates_of(out, "finished") == {"hpd-100-1": date(2021, 12, 31)}
    assert dates_of(out, "final_certificate") == {}


def test_lottery_opened_is_the_earliest_accepted_lottery():
    found = links(
        {"dataset_key": "lottery_buildings", "record_key": "lb-1", "method": "lottery"},
        {"dataset_key": "lottery_buildings", "record_key": "lb-2", "method": "lottery"},
    )
    lotteries = pd.DataFrame(
        {"record_key": ["lb-1", "lb-2"], "opened": [date(2023, 5, 1), date(2022, 11, 1)]}
    )
    assert dates_of(ms.lottery_opened(found, lotteries), "lottery_opened") == {
        "hpd-100-1": date(2022, 11, 1)
    }


def _snapshot(record_key, day, status, lottery_id="L1"):
    when = datetime(2026, 12, day, 8, tzinfo=UTC)
    return {"record_key": record_key, "changed_at": when, "lottery_id": lottery_id,
            "lottery_status": status}  # fmt: skip


def test_a_fill_is_observed_only_when_the_status_changes_between_snapshots():
    history = pd.DataFrame(
        [
            _snapshot("lot-1", 2, "Tenant Selection"),
            _snapshot("lot-1", 9, "All Units Filled"),
            _snapshot("lot-1", 12, "All Units Filled"),
            _snapshot("lot-2", 2, "All Units Filled", "L2"),  # already filled when first seen
        ]
    )
    fills = ms.observed_fills(history)
    assert list(zip(fills.lottery_id, fills.filled_on, strict=True)) == [("L1", date(2026, 12, 9))]
    assert ms.observed_fills(history.iloc[0:0]).empty


def test_fill_days_switch_to_our_median_at_30_observations():
    assert ms.fill_days(pd.Series([100] * 29)) == ms.DEFAULT_FILL_DAYS
    assert ms.fill_days(pd.Series([100] * 30)) == 100


def test_occupied_is_observed_when_seen_otherwise_finished_plus_210_days_estimated():
    finished = pd.DataFrame(
        {
            "project_id": ["hpd-100"] * 3,
            "building_id": ["hpd-100-1", "hpd-100-2", "hpd-100-3"],
            "occurred_on": [date(2026, 6, 1)] * 3,
        }
    )
    b = buildings(
        {}, {"building_id": "hpd-100-2"},
        {"building_id": "hpd-100-3", "is_new_construction": False},
    )  # fmt: skip
    found = links({"dataset_key": "lottery_buildings", "record_key": "lb-1", "method": "lottery"})
    lotteries = pd.DataFrame({"record_key": ["lb-1"], "lottery_id": ["L1"]})
    fills = pd.DataFrame(
        {"lottery_id": ["L1"], "record_key": ["lot-1"], "filled_on": [date(2026, 12, 9)]}
    )
    out = ms.occupied(finished, b, found, lotteries, fills)
    by = {r.building_id: r for r in out.itertuples()}
    assert set(by) == {"hpd-100-1", "hpd-100-2"}  # preservation buildings get no occupied date
    assert (by["hpd-100-1"].occurred_on, by["hpd-100-1"].is_estimated) == (date(2026, 12, 9), False)
    assert by["hpd-100-1"].record_key == "lot-1"
    assert by["hpd-100-2"].occurred_on == date(2026, 6, 1) + timedelta(days=210)
    assert by["hpd-100-2"].is_estimated


def test_review_filed_is_the_earliest_accepted_review():
    found = links(
        {"dataset_key": "review_projects", "record_key": "r1", "method": "review_lot"},
        {"dataset_key": "review_projects", "record_key": "r2", "method": "review_number"},
        {"dataset_key": "review_projects", "record_key": "r3", "method": "review_lot",
         "status": "rejected"},
    )  # fmt: skip
    reviews = pd.DataFrame(
        {
            "record_key": ["r1", "r2", "r3"],
            "first_date": [date(2015, 3, 1), date(2014, 7, 1), date(2010, 1, 1)],
        }
    )
    assert dates_of(ms.review_filed(found, reviews), "review_filed") == {
        "hpd-100": date(2014, 7, 1)
    }


def landuse(*rows):
    base = {
        "dataset_key": "landuse_projects", "status": "Complete", "is_rezoning": False,
        "filed": None, "app_filed": None, "certified": None, "approved": None, "completed": None,
    }  # fmt: skip
    return pd.DataFrame([{**base, **r} for r in rows])


def test_landuse_prefers_the_rezoning_application_on_the_rezoning_path():
    found = links(
        {"dataset_key": "landuse_projects", "record_key": "permit", "method": "landuse_lot"},
        {"dataset_key": "landuse_projects", "record_key": "rezone", "method": "landuse_lot"},
    )
    table = landuse(
        {"record_key": "permit", "filed": date(2012, 1, 1), "certified": date(2012, 1, 1),
         "completed": date(2012, 9, 1)},
        {"record_key": "rezone", "is_rezoning": True, "app_filed": date(2015, 2, 1),
         "filed": date(2015, 2, 1), "certified": date(2016, 1, 4), "completed": date(2016, 8, 1)},
    )  # fmt: skip
    projects = pd.DataFrame({"project_id": ["hpd-100"], "path": ["rezoning"]})
    out = ms.landuse_milestones(projects, found, table)
    assert set(out.record_key) == {"rezone"}
    assert dates_of(out, "landuse_filed") == {"hpd-100": date(2015, 2, 1)}
    assert dates_of(out, "landuse_certified") == {"hpd-100": date(2016, 1, 4)}
    # No approval date is published: a completed application's completion date stands in.
    assert dates_of(out, "landuse_approved") == {"hpd-100": date(2016, 8, 1)}
    # On the as-of-right path the earliest application is used.
    projects["path"] = "as_of_right"
    assert set(ms.landuse_milestones(projects, found, table).record_key) == {"permit"}


def test_landuse_approval_needs_an_approval_date_or_a_completed_application():
    found = links({"dataset_key": "landuse_projects", "record_key": "a", "method": "landuse_lot"})
    table = landuse(
        {"record_key": "a", "status": "Active", "certified": date(2025, 1, 6),
         "completed": date(2025, 9, 1)},
    )  # fmt: skip
    projects = pd.DataFrame({"project_id": ["hpd-100"], "path": ["rezoning"]})
    out = ms.landuse_milestones(projects, found, table)
    assert dates_of(out, "landuse_approved") == {}
    # app_filed is the filing date itself; no fallback to certification for the milestone.
    assert dates_of(out, "landuse_filed") == {}


def test_first_public_trace_is_the_earliest_real_date_never_an_estimate():
    found = pd.DataFrame(
        [
            ("hpd-100", "hpd-100-1", "started", date(2020, 1, 15), "hpd_production_buildings", None, False),
            ("hpd-100", "hpd-100-1", "nb_filed", date(2018, 4, 2), "dob_now_filings", "now-1", False),
            ("hpd-100", None, "review_filed", date(2016, 5, 1), "review_projects", "r1", False),
            ("hpd-100", "hpd-100-1", "occupied", date(2010, 1, 1), None, None, True),
        ],
        columns=ms.MILESTONE_COLUMNS,
    )  # fmt: skip
    trace = ms.first_public_trace(found)
    assert len(trace) == 1
    row = trace.iloc[0]
    assert (row.occurred_on, row.dataset_key, row.record_key) == (
        date(2016, 5, 1), "review_projects", "r1",
    )  # fmt: skip
    assert row.building_id is None and row.milestone == "first_public_trace"


def test_first_public_trace_counts_every_accepted_links_own_date():
    found = pd.DataFrame(
        [("hpd-100", "hpd-100-1", "nb_filed", date(2013, 4, 4), "housing_database", "new", False)],
        columns=ms.MILESTONE_COLUMNS,
    )
    linked = links(
        {"dataset_key": "housing_database", "record_key": "old", "method": "nb_job_by_bin",
         "source_date": date(2007, 8, 14)},
        {"dataset_key": "landuse_projects", "record_key": "zap", "method": "landuse_lot",
         "status": "rejected", "source_date": date(2001, 1, 1)},
    )  # fmt: skip
    row = ms.first_public_trace(found, linked).iloc[0]
    assert (row.occurred_on, row.record_key) == (date(2007, 8, 14), "old")
