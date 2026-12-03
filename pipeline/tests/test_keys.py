from datetime import date

import pandas as pd
import pytest

from pipeline.linking import keys
from pipeline.linking.sources import base_lot, build_lot_map


@pytest.mark.parametrize(
    "value, expected",
    [
        ("Manhattan", 1), ("BRONX", 2), ("BK", 3), ("QN", 4), ("STATEN ISLAND", 5),
        ("3", 3), ("BK16", 3), ("MN 09", 1), ("310", 3), ("Citywide", None), ("", None),
        (None, None),
    ],
)  # fmt: skip
def test_borough_code(value, expected):
    assert keys.borough_code(value) == expected


def test_bbl_from_parts():
    assert keys.bbl("STATEN ISLAND", "07093", "00006") == "5070930006"
    assert keys.bbl("Brooklyn", "3874", "1") == "3038740001"
    assert keys.bbl("BK16", "3614", "32") == "3036140032"
    assert keys.bbl("Brooklyn", "0", "1") is None
    assert keys.bbl("Citywide", "1", "1") is None
    assert keys.bbl("Queens", "abc", "1") is None


def test_clean_bbl():
    assert keys.clean_bbl("3054280092") == "3054280092"
    assert keys.clean_bbl("3054280092.0") == "3054280092"
    assert keys.clean_bbl("3194424") is None  # a building number in the tax lot column
    assert keys.clean_bbl("0000000000") is None
    assert keys.clean_bbl("3000000001") is None  # block zero
    assert keys.clean_bbl(None) is None


def test_condo_billing_lot():
    assert keys.is_condo_billing_lot("2024417501")
    assert keys.is_condo_billing_lot("1018267599")
    assert not keys.is_condo_billing_lot("1018267600")
    assert not keys.is_condo_billing_lot("1018260001")


def test_placeholder_bins_are_ignored():
    assert keys.is_placeholder_bin("3000000")
    assert keys.clean_bin("3000000") is None
    assert keys.clean_bin("1000000") is None
    assert keys.clean_bin("3128179") == "3128179"
    assert keys.clean_bin("3128179.0") == "3128179"
    assert keys.clean_bin("123") is None
    assert keys.clean_bin("") is None


def test_job_number_drops_document_suffix():
    assert keys.job_number("B00505340-S4") == "B00505340"
    assert keys.job_number("b00505340-I1") == "B00505340"
    assert keys.job_number("321383560") == "321383560"
    assert keys.job_number(" ") is None


@pytest.mark.parametrize(
    "value, expected",
    [
        ("2020-11-17T00:00:00.000", date(2020, 11, 17)),
        ("12/12/2000", date(2000, 12, 12)),
        ("04/08/21 12:42:32 PM", date(2021, 4, 8)),
        ("", None),
        (None, None),
        ("not a date", None),
        ("2020-13-45T00:00:00.000", None),
        (date(2024, 1, 2), date(2024, 1, 2)),
    ],
)
def test_parse_date(value, expected):
    assert keys.parse_date(value) == expected


def test_address_key_normalizes_suffixes_and_ordinals():
    a = keys.address_key("Brooklyn", "280", "Meeker Ave")
    b = keys.address_key("BK", "280", "MEEKER AVENUE")
    assert a == b == "3|280|MEEKER AVE"
    assert keys.address_key("Manhattan", "285", "West 110th Street") == keys.address_key(
        "MN", "285", "W 110 ST"
    )
    assert keys.address_key("Queens", "99-45", "66 Avenue") == "4|99-45|66 AVE"
    assert keys.address_key("Queens", "----", "66 Avenue") is None


def test_normalize_name():
    assert (
        keys.normalize_name("WHGA ROBINSON PARK HDFC.HPO.FY21 (SCHREIBER)") == "WHGA ROBINSON PARK"
    )
    assert keys.normalize_name("The Bay NYC, LLC") == "BAY NYC"
    assert keys.normalize_name(None) == ""


@pytest.mark.parametrize(
    "brief, expected",
    [
        ("P&P/LDA-SUMIT II REHAB(ART V, SECT 8, 199DU'S)", 199),
        ("CONVERSION ... CONSISTING OF 66 DU'S FOR THE ELDERLY", 66),
        ("a 7-story building with 112 dwelling units and 1,250 units of parking", 1250),
        ("approximately 96 DUs", 96),
        ("a grocery store", None),
        (None, None),
    ],
)
def test_proposed_homes(brief, expected):
    assert keys.proposed_homes(brief) == expected


def test_lot_map_maps_billing_and_unit_lots_to_base_lots():
    billing = pd.DataFrame(
        {
            "condo_billing_bbl": ["2024417501", "1012457502", "1012457502"],
            "condo_base_bbl": ["2024410002", "1012450020", "1012450009"],
        }
    )
    units = pd.DataFrame({"unit_bbl": ["1017501001"], "condo_base_bbl": ["1017500042"]})
    lot_map = build_lot_map(billing, units)
    mapping = dict(zip(lot_map.bbl, lot_map.base_bbl, strict=True))
    assert mapping["2024417501"] == "2024410002"
    assert mapping["1012457502"] == "1012450009"  # listed twice: the lowest base lot
    assert mapping["1017501001"] == "1017500042"
    lots = pd.Series(["2024417501", "3000010001", None])
    mapped = base_lot(lots, lot_map)
    assert mapped[:2].tolist() == ["2024410002", "3000010001"]
    assert pd.isna(mapped[2])
