from datetime import date

import pandas as pd
import pytest

from pipeline.linking import backbone, derive

D = date


@pytest.mark.parametrize(
    "channel, start, job, permit, cert, completion, lot_only, grade",
    [
        # city_financed: job filed, then start, then finished
        ("city_financed", D(2020, 1, 1), D(2019, 1, 1), D(2019, 6, 1), D(2022, 1, 1), D(2022, 1, 1), False, "A"),
        ("city_financed", D(2020, 1, 1), D(2019, 1, 1), None, None, None, False, "A"),  # not finished yet
        ("city_financed", D(2020, 1, 1), D(2019, 1, 1), None, D(2022, 1, 1), None, True, "B"),
        ("city_financed", D(2020, 1, 1), None, None, D(2022, 1, 1), D(2022, 1, 1), False, "B"),
        ("city_financed", D(2020, 1, 1), D(2019, 1, 1), None, None, D(2022, 1, 1), False, "B"),
        ("city_financed", D(2020, 1, 1), None, None, None, D(2022, 1, 1), False, "C"),
        ("city_financed", D(2020, 1, 1), D(2021, 1, 1), None, D(2022, 1, 1), D(2022, 1, 1), False, "C"),
        ("city_financed", D(2020, 1, 1), D(2019, 1, 1), None, D(2019, 6, 1), None, False, "C"),
        ("city_financed", D(2020, 1, 1), D(2019, 1, 1), None, D(2018, 6, 1), None, False, "C"),
        # required_share: the start comes near completion, so job before permit before finished
        ("required_share", D(2023, 1, 1), D(2019, 1, 1), D(2019, 6, 1), D(2022, 6, 1), D(2022, 6, 1), False, "A"),
        ("required_share", D(2023, 1, 1), D(2019, 1, 1), D(2018, 6, 1), D(2022, 6, 1), None, False, "C"),
        ("required_share", D(2023, 1, 1), D(2019, 1, 1), D(2023, 6, 1), D(2022, 6, 1), None, False, "C"),
    ],
)  # fmt: skip
def test_grade_building(channel, start, job, permit, cert, completion, lot_only, grade):
    assert (
        derive.grade_building(channel, start, job, permit, cert, completion, lot_only)[0] == grade
    )


def test_grade_reason_is_plain_words():
    grade, reason = derive.grade_building(
        "city_financed", D(2020, 1, 1), None, None, None, D(2022, 1, 1)
    )
    assert grade == "C"
    assert reason == "no new building job found; finished but no certificate of occupancy found"


def test_project_grade_is_the_worst_building_grade():
    grades = pd.DataFrame(
        {
            "building_id": ["a", "b", "c"],
            "project_id": ["p1", "p1", "p2"],
            "quality_grade": ["A", "C", "B"],
            "grade_reason": ["fine", "bad", "meh"],
        }
    )
    out = derive.project_grades(grades)
    assert out.loc["p1", "quality_grade"] == "C"
    assert out.loc["p2", "quality_grade"] == "B"


def test_path_is_rezoning_only_with_an_accepted_zoning_change():
    projects = pd.DataFrame({"project_id": ["p1", "p2", "p3"]})
    links = pd.DataFrame(
        {
            "project_id": ["p1", "p2", "p3"],
            "dataset_key": ["landuse_projects"] * 3,
            "record_key": ["zm", "zm", "special"],
            "status": ["auto", "queued", "accepted"],
        }
    )
    landuse = pd.DataFrame({"record_key": ["zm", "special"], "is_rezoning": [True, False]})
    assert derive.paths(projects, links, landuse).tolist() == [
        "rezoning", "as_of_right", "as_of_right",
    ]  # fmt: skip


@pytest.mark.parametrize(
    "program, benefit, new, expected",
    [
        ("Multifamily Finance Program", "420c", True, ("city_financed", "city_financed_new")),
        ("Small Homes Program", None, True, ("city_financed", "city_financed_new")),
        ("Multifamily Incentives Program", "421a", True, ("required_share", "tax_incentive_421a_485x")),
        ("Multifamily Incentives Program", "485-X", True, ("required_share", "tax_incentive_421a_485x")),
        ("Multifamily Incentives Program", "467-M", True, ("required_share", "office_conversion_467m")),
        ("Multifamily Incentives Program", "420c", True, ("required_share", "inclusionary_housing")),
        ("Multifamily Incentives Program", float("nan"), True, ("required_share", "inclusionary_housing")),
        ("Homeowner Assistance Program", None, True, ("city_financed", "down_payment_assistance")),
        ("Multifamily Finance Program", "J-51", False, ("city_financed", None)),
        ("Something New", None, True, ("unknown", None)),
    ],
)  # fmt: skip
def test_channel_and_rule(program, benefit, new, expected):
    assert backbone.channel_and_rule(program, benefit, new) == expected


def test_community_district():
    assert backbone.community_district("MN-09") == 109
    assert backbone.community_district("BK-10") == 310
    assert backbone.community_district("") is None


def _landuse(**overrides):
    row = {
        "dataset_key": "landuse_projects",
        "record_key": "r1",
        "landuse_id": "P2020K0001",
        "name": "100 Main Street",
        "brief": "Rezoning to facilitate a 7-story building with 96 DUs",
        "borough": "Brooklyn",
        "community_district": "K14",
        "status": "Active",
        "filed": D(2021, 1, 1),
        "certified": None,
        "approved": None,
        "completed": None,
        "ceqr_number": None,
        "is_rezoning": True,
        "applicant": "HPD",
        "lead_agency": "",
        "mih": False,
    }
    row.update(overrides)
    return row


def test_landuse_candidates():
    landuse = pd.DataFrame(
        [
            _landuse(),
            _landuse(record_key="r2", landuse_id="B", applicant="Some LLC", mih=True),
            _landuse(record_key="r3", landuse_id="C", applicant="Some LLC"),  # no housing tie
            _landuse(record_key="r4", landuse_id="D", status="Withdrawn-Other"),
            _landuse(record_key="r5", landuse_id="E", filed=D(2009, 1, 1)),  # too old
            _landuse(record_key="r6", landuse_id="F"),  # already linked
            _landuse(record_key="r7", landuse_id="G", applicant="Boston Tremont Housing Development Fund Corp"),
            _landuse(record_key="r8", landuse_id="H", brief="Rehabilitation of 40 DUs"),
        ]
    )  # fmt: skip
    out = derive.landuse_candidates(landuse, linked_records={"r6"}).set_index("project_id")
    assert sorted(out.index) == ["zap-B", "zap-H", "zap-P2020K0001"]
    first = out.loc["zap-P2020K0001"]
    assert first.total_homes == 96 and first.homes_are_estimated
    assert first.channel == "city_financed" and first.path == "rezoning"
    assert first.community_district == 314
    assert out.loc["zap-B", "channel"] == "required_share"
    assert not out.loc["zap-H", "is_new_construction"]


def test_review_candidates():
    reviews = pd.DataFrame(
        {
            "dataset_key": "review_projects",
            "record_key": ["a", "b", "c", "d"],
            "ceqr": ["20HPD001K", "20HPD002K", "20DCP003K", "20HPD004K"],
            "name": ["New Homes", "Old", "Planning", "GHPP Preservation"],
            "description": ["120 dwelling units", None, None, None],
            "lead_agency": ["Department of Housing Preservation & Development"] * 2
            + ["Department of City Planning", "Department of Housing Preservation & Development"],
            "borough": ["Brooklyn"] * 4,
            "first_date": [D(2021, 1, 1), D(2010, 1, 1), D(2021, 1, 1), D(2021, 1, 1)],
            "ended": [False, False, False, False],
        }
    )
    out = derive.review_candidates(reviews, linked_records=set()).set_index("project_id")
    assert sorted(out.index) == ["ceqr-20HPD001K", "ceqr-20HPD004K"]
    assert out.loc["ceqr-20HPD001K", "total_homes"] == 120
    assert not out.loc["ceqr-20HPD004K", "is_new_construction"]


def test_visible_on_is_the_earliest_watched_record_linked_to_a_project():
    landuse = pd.DataFrame(
        [
            _landuse(record_key="agency", applicant="HPD"),
            _landuse(record_key="private", applicant="Some LLC"),  # not watched
            _landuse(record_key="inclusionary", applicant="Some LLC", mih=True),
        ]
    )
    reviews = pd.DataFrame(
        {
            "dataset_key": "review_projects",
            "record_key": ["led", "planning"],
            "lead_agency": ["Department of Housing Preservation & Development",
                            "Department of City Planning"],
        }
    )  # fmt: skip
    links = pd.DataFrame(
        [
            ("p1", "landuse_projects", "agency", "auto", D(2019, 5, 1)),
            ("p1", "review_projects", "led", "accepted", D(2018, 2, 1)),
            ("p1", "landuse_projects", "private", "auto", D(2015, 1, 1)),  # earlier, not watched
            ("p2", "review_projects", "led", "queued", D(2017, 1, 1)),  # not decided yet
            ("p2", "review_projects", "planning", "auto", D(2016, 1, 1)),  # not watched
            ("p3", "landuse_projects", "inclusionary", "auto", D(2020, 3, 1)),
            ("p4", "review_projects", "led", "rejected", D(2017, 1, 1)),
        ],
        columns=["project_id", "dataset_key", "record_key", "status", "source_date"],
    )
    assert derive.visible_on(links, landuse, reviews).to_dict() == {
        "p1": D(2018, 2, 1),
        "p3": D(2020, 3, 1),
    }
    assert derive.visible_on(links[links.project_id == "p4"], landuse, reviews).empty


def test_a_city_financed_project_is_visible_only_through_housing_agency_records():
    landuse = pd.DataFrame(
        [
            _landuse(record_key="inclusionary", applicant="Some LLC", mih=True),
            _landuse(record_key="agency", applicant="HPD"),
        ]
    )
    reviews = pd.DataFrame(columns=["dataset_key", "record_key", "lead_agency"])
    links = pd.DataFrame(
        [
            ("city", "landuse_projects", "inclusionary", "auto", D(2016, 1, 1)),
            ("city", "landuse_projects", "agency", "auto", D(2018, 1, 1)),
            ("city-mih-only", "landuse_projects", "inclusionary", "auto", D(2016, 1, 1)),
            ("required", "landuse_projects", "inclusionary", "auto", D(2016, 1, 1)),
        ],
        columns=["project_id", "dataset_key", "record_key", "status", "source_date"],
    )
    channels = pd.Series(
        {"city": "city_financed", "city-mih-only": "city_financed", "required": "required_share"}
    )
    # An inclusionary application by a private applicant makes a required-share candidate,
    # so it cannot show a city-financed project before its start.
    assert derive.visible_on(links, landuse, reviews, channels).to_dict() == {
        "city": D(2018, 1, 1),
        "required": D(2016, 1, 1),
    }
