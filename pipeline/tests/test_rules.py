"""One test per matching rule: a match, the time-window edges, and a near miss."""

from datetime import date

import pandas as pd

from pipeline.linking import rules

START = date(2020, 6, 15)


def buildings(**overrides):
    row = {
        "building_id": "hpd-100-1",
        "project_id": "hpd-100",
        "hpd_project_id": "100",
        "hpd_building_id": "1",
        "name": "MEEKER GARDENS",
        "address": "280 MEEKER AVENUE",
        "bin": "3000001",
        "bbl": "3027420009",
        "base_bbl": "3027420009",
        "address_key": "3|280|MEEKER AVE",
        "start_date": START,
        "is_new_construction": True,
        "is_confidential": False,
    }
    row.update(overrides)
    return pd.DataFrame([row])


def jobs(*rows):
    base = {
        "job_number": "B00000001",
        "dataset_key": "dob_now_filings",
        "record_key": "row-1",
        "bin": "3000001",
        "bbl": "3027420009",
        "base_bbl": "3027420009",
        "filed": date(2019, 1, 1),
        "permit": date(2019, 6, 1),
        "withdrawn": False,
        "hpd_id": None,
        "address_key": None,
    }
    return pd.DataFrame([{**base, **r} for r in rows])


def accepted(*rows):
    base = {"building_id": "hpd-100-1", "project_id": "hpd-100", "status": "auto"}
    return pd.DataFrame([{**base, **r} for r in rows])


def test_within_window_edges():
    assert rules.within(date(2012, 6, 15), START, 8, 2)
    assert not rules.within(date(2012, 6, 14), START, 8, 2)
    assert rules.within(date(2022, 6, 15), START, 8, 2)
    assert not rules.within(date(2022, 6, 16), START, 8, 2)
    assert not rules.within(None, START, 8, 2)
    assert rules.within(date(2016, 2, 29), date(2024, 2, 29), 8, 0)  # leap day


def test_housing_database_id_matches_project_and_building():
    j = jobs(
        {"dataset_key": "housing_database", "record_key": "h1", "hpd_id": "100/1"},
        {"dataset_key": "housing_database", "record_key": "h2", "hpd_id": "100/2"},
        {"dataset_key": "housing_database", "record_key": "h3", "hpd_id": None},
    )
    links = rules.housing_database_id(buildings(), j)
    assert links.record_key.tolist() == ["h1"]
    assert links.score.tolist() == [1.0]
    assert links.method.tolist() == ["housing_database_id"]


def test_nb_job_by_bin_window():
    j = jobs(
        {"record_key": "in-early", "filed": date(2012, 6, 15)},
        {"record_key": "too-early", "filed": date(2012, 6, 14)},
        {"record_key": "in-late", "filed": date(2022, 6, 15)},
        {"record_key": "too-late", "filed": date(2022, 6, 16)},
        {"record_key": "other-bin", "bin": "3000002"},
        {"record_key": "no-date", "filed": None},
    )
    links = rules.nb_job_by_bin(buildings(), j)
    assert sorted(links.record_key) == ["in-early", "in-late"]
    assert set(links.score) == {1.0}


def test_nb_job_by_bin_skips_buildings_without_a_number_and_preservation():
    j = jobs({"record_key": "a"})
    assert rules.nb_job_by_bin(buildings(bin=None), j).empty
    assert rules.nb_job_by_bin(buildings(is_new_construction=False), j).empty
    assert rules.nb_job_by_bin(buildings(is_confidential=True), j).empty


def test_nb_job_by_lot_only_when_no_exact_job_found():
    j = jobs({"record_key": "lot-job", "bin": "3999999"})
    links = rules.nb_job_by_lot(buildings(), j, found=pd.DataFrame({"building_id": []}))
    assert links.record_key.tolist() == ["lot-job"]
    assert links.score.tolist() == [0.8]
    found = pd.DataFrame({"building_id": ["hpd-100-1"]})
    assert rules.nb_job_by_lot(buildings(), j, found=found).empty


def test_nb_job_by_lot_uses_the_condominium_base_lot():
    # The building sits on a billing lot that maps to base lot 3027420001.
    b = buildings(bbl="3027427501", base_bbl="3027420001")
    j = jobs({"record_key": "base", "base_bbl": "3027420001", "bin": None})
    links = rules.nb_job_by_lot(b, j, found=pd.DataFrame({"building_id": []}))
    assert links.record_key.tolist() == ["base"]


def test_job_by_job_number_links_the_same_job_in_other_sources():
    j = jobs(
        {"dataset_key": "housing_database", "record_key": "h1", "job_number": "B1"},
        {"dataset_key": "dob_now_filings", "record_key": "n1", "job_number": "B1"},
        {"dataset_key": "dob_now_filings", "record_key": "n2", "job_number": "B2"},
    )
    ok = accepted({"dataset_key": "housing_database", "record_key": "h1"})
    links = rules.job_by_job_number(j, ok)
    assert links.record_key.tolist() == ["n1"]
    assert links.building_id.tolist() == ["hpd-100-1"]


def certificates(*rows):
    base = {
        "dataset_key": "dob_now_certificates",
        "record_key": "c1",
        "bin": "3000001",
        "job_number": None,
        "issued": date(2021, 1, 1),
        "is_final": False,
    }
    return pd.DataFrame([{**base, **r} for r in rows])


def test_certificate_by_bin_issued_after_the_job_filing():
    j = jobs({"record_key": "job", "filed": date(2019, 1, 1)})
    ok = accepted({"dataset_key": "dob_now_filings", "record_key": "job"})
    c = certificates(
        {"record_key": "after", "issued": date(2021, 1, 1)},
        {"record_key": "same-day", "issued": date(2019, 1, 1)},
        {"record_key": "before", "issued": date(2018, 12, 31)},
    )
    links = rules.certificate(buildings(), c, j, ok)
    assert sorted(links.record_key) == ["after", "same-day"]


def test_certificate_by_job_number_when_bins_differ():
    j = jobs({"record_key": "job", "job_number": "321383560"})
    ok = accepted({"dataset_key": "dob_now_filings", "record_key": "job"})
    c = certificates({"record_key": "by-job", "bin": "3999999", "job_number": "321383560"})
    links = rules.certificate(buildings(), c, j, ok)
    assert links.record_key.tolist() == ["by-job"]
    assert links.matched_on.tolist() == ["321383560"]


def test_certificate_without_a_job_uses_the_start_date():
    no_jobs = accepted({"dataset_key": "none", "record_key": "x"}).iloc[0:0]
    c = certificates(
        {"record_key": "recent", "issued": date(2018, 6, 15)},
        {"record_key": "old", "issued": date(2018, 6, 14)},  # an older building at this number
    )
    links = rules.certificate(buildings(), c, jobs({"record_key": "j"}), no_jobs)
    assert links.record_key.tolist() == ["recent"]


def landuse(*rows):
    base = {
        "dataset_key": "landuse_projects",
        "record_key": "lu1",
        "landuse_id": "P2018K0001",
        "name": "Some Rezoning",
        "borough": "Brooklyn",
        "status": "Complete",
        "filed": date(2015, 1, 1),
        "ceqr_number": "18DCP001K",
        "is_rezoning": True,
    }
    return pd.DataFrame([{**base, **r} for r in rows])


def lu_lots(*pairs):
    return pd.DataFrame(pairs, columns=["landuse_id", "base_bbl"])


def test_landuse_by_lot_scores_name_matches_higher():
    lu = landuse(
        {"record_key": "named", "landuse_id": "A", "name": "Meeker Gardens Rezoning"},
        {"record_key": "unnamed", "landuse_id": "B", "name": "Zoning text change"},
    )
    lots = lu_lots(("A", "3027420009"), ("B", "3027420009"))
    links = rules.landuse_by_lot(buildings(), lu, lots).set_index("record_key")
    assert links.loc["named", "score"] == 0.9
    assert links.loc["unnamed", "score"] == 0.7


def test_landuse_by_lot_matches_on_address_in_the_name():
    lu = landuse({"name": "280 Meeker Avenue Rezoning"})
    links = rules.landuse_by_lot(
        buildings(name="WILLIAMSBURG HDFC"), lu, lu_lots(("P2018K0001", "3027420009"))
    )
    assert links.score.tolist() == [0.9]


def test_landuse_by_lot_window_and_exclusions():
    lots = lu_lots(
        ("old", "3027420009"), ("edge", "3027420009"), ("after", "3027420009"),
        ("citywide", "3027420009"), ("withdrawn", "3027420009"), ("big", "3027420009"),
    )  # fmt: skip
    big_lots = lu_lots(*[("big", f"30274{i:05d}") for i in range(1, 60)])
    lu = landuse(
        {"record_key": "old", "landuse_id": "old", "filed": date(2008, 6, 14)},
        {"record_key": "edge", "landuse_id": "edge", "filed": date(2008, 6, 15)},
        {"record_key": "after", "landuse_id": "after", "filed": date(2020, 6, 16)},
        {"record_key": "citywide", "landuse_id": "citywide", "borough": "Citywide"},
        {"record_key": "withdrawn", "landuse_id": "withdrawn", "status": "Withdrawn-Other"},
        {"record_key": "big", "landuse_id": "big"},
    )
    links = rules.landuse_by_lot(buildings(), lu, pd.concat([lots, big_lots]))
    assert links.record_key.tolist() == ["edge"]


def reviews(*rows):
    base = {
        "dataset_key": "review_projects",
        "record_key": "r1",
        "ceqr": "18DCP001K",
        "name": "Some review",
        "first_date": date(2016, 1, 1),
        "ended": False,
    }
    return pd.DataFrame([{**base, **r} for r in rows])


def test_review_by_number_follows_an_accepted_landuse_link():
    lu = landuse({"record_key": "lu1", "ceqr_number": "18DCP001K"})
    r = reviews({"record_key": "r1"}, {"record_key": "r2", "ceqr": "19HPD002K"})
    ok = accepted({"dataset_key": "landuse_projects", "record_key": "lu1"})
    links = rules.review_by_number(lu, r, ok)
    assert links.record_key.tolist() == ["r1"]
    assert links.score.tolist() == [1.0]
    queued_only = ok.iloc[0:0]
    assert rules.review_by_number(lu, r, queued_only).empty


def test_review_by_lot_window_and_ended_reviews():
    r = reviews(
        {"record_key": "in", "ceqr": "A", "first_date": date(2008, 6, 15)},
        {"record_key": "too-old", "ceqr": "B", "first_date": date(2008, 6, 14)},
        {"record_key": "after", "ceqr": "C", "first_date": date(2020, 6, 16)},
        {"record_key": "ended", "ceqr": "D", "ended": True},
    )
    lots = pd.DataFrame({"ceqr": list("ABCD"), "base_bbl": ["3027420009"] * 4})
    links = rules.review_by_lot(buildings(), r, lots)
    assert links.record_key.tolist() == ["in"]
    assert links.score.tolist() == [0.6]


def lottery_buildings(*rows):
    base = {
        "dataset_key": "lottery_buildings",
        "record_key": "l1",
        "lottery_id": "5682",
        "hpd_building_id": None,
        "bbl": "3027420009",
        "base_bbl": "3027420009",
        "bin": None,
        "address_key": None,
        "name": "Meeker Apartments",
        "opened": date(2022, 1, 1),
    }
    return pd.DataFrame([{**base, **r} for r in rows])


def test_lottery_by_lot_or_address_within_five_years_after_start():
    lb = lottery_buildings(
        {"record_key": "by-lot"},
        {"record_key": "by-address", "base_bbl": "3999990001", "address_key": "3|280|MEEKER AVE"},
        {"record_key": "start-day", "opened": START},
        {"record_key": "before-start", "opened": date(2020, 6, 14)},
        {"record_key": "too-late", "opened": date(2025, 6, 16)},
        {"record_key": "elsewhere", "base_bbl": "3999990001"},
    )
    links = rules.lottery(buildings(), lb)
    assert sorted(links.record_key) == ["by-address", "by-lot", "start-day"]
    assert set(links.score) == {0.9}


def test_lottery_scores_one_when_the_building_id_agrees():
    lb = lottery_buildings({"hpd_building_id": "1"})
    assert rules.lottery(buildings(), lb).score.tolist() == [1.0]
    # The building id alone, with no tax lot or address agreement, is not a match.
    lb = lottery_buildings({"hpd_building_id": "1", "base_bbl": "3999990001"})
    assert rules.lottery(buildings(), lb).empty


def test_review_by_lot_scores_name_matches_higher():
    r = reviews(
        {"record_key": "named", "ceqr": "A", "name": "Meeker Gardens"},
        {"record_key": "by-address", "ceqr": "B", "name": "280 Meeker Avenue Rezoning"},
        {"record_key": "other", "ceqr": "C", "name": "Taxi depot expansion"},
    )
    lots = pd.DataFrame({"ceqr": list("ABC"), "base_bbl": ["3027420009"] * 3})
    links = rules.review_by_lot(buildings(), r, lots).set_index("record_key")
    assert links.loc["named", "score"] == 0.9
    assert links.loc["by-address", "score"] == 0.9
    assert links.loc["other", "score"] == 0.6


def test_review_same_block_queues_a_named_review_on_a_renumbered_lot():
    agency = "Department of Housing Preservation & Development"
    r = reviews(
        {"record_key": "named", "ceqr": "A", "name": "Meeker Gardens", "lead_agency": agency},
        {"record_key": "by-address", "ceqr": "B", "name": "280 Meeker Ave", "lead_agency": agency},
        {"record_key": "same-lot", "ceqr": "C", "name": "Meeker Gardens", "lead_agency": agency},
        {"record_key": "other-block", "ceqr": "D", "name": "Meeker Gardens", "lead_agency": agency},
        {"record_key": "other-name", "ceqr": "E", "name": "Taxi depot", "lead_agency": agency},
        {"record_key": "planning", "ceqr": "F", "name": "Meeker Gardens",
         "lead_agency": "Department of City Planning"},
        {"record_key": "after", "ceqr": "G", "name": "Meeker Gardens", "lead_agency": agency,
         "first_date": date(2020, 6, 16)},
        {"record_key": "too-old", "ceqr": "H", "name": "Meeker Gardens", "lead_agency": agency,
         "first_date": date(2008, 6, 14)},
        {"record_key": "ended", "ceqr": "I", "name": "Meeker Gardens", "lead_agency": agency,
         "ended": True},
        {"record_key": "area-wide", "ceqr": "J", "name": "Meeker Gardens", "lead_agency": agency},
    )  # fmt: skip
    neighbor = "3027420001"  # same block (302742), another lot
    lots = pd.DataFrame(
        [(c, neighbor) for c in "ABEFGHI"]
        + [("C", "3027420009"), ("D", "3027430001")]
        + [("J", f"30274{i:05d}") for i in range(51)],
        columns=["ceqr", "base_bbl"],
    )
    links = rules.review_same_block(buildings(), r, lots)
    assert sorted(links.record_key) == ["by-address", "named"]
    assert set(links.score) == {0.7}  # always queued for a reviewer
    assert set(links.method) == {"review_block"}
    assert set(links.matched_on) == {"302742"}
