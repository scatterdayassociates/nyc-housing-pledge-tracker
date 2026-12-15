"""Job parsers keep the homes each new building proposes, for the fuel view."""

import pandas as pd

from pipeline.linking import link, sources


def test_job_parsers_read_proposed_homes_as_whole_numbers():
    now = sources.jobs_from_now(
        pd.DataFrame(
            [
                {
                    "record_key": "a",
                    "job_filing_number": "B00000001-I1",
                    "filing_status": "Approved",
                    "borough": "BROOKLYN",
                    "block": "1",
                    "lot": "1",
                    "bin": "3000001",
                    "house_no": "1",
                    "street_name": "MAIN STREET",
                    "filing_date": "2025-08-01",
                    "first_permit_date": None,
                    "proposed_dwelling_units": "20",
                },
                {
                    "record_key": "b",
                    "job_filing_number": "B00000002-I1",
                    "filing_status": "Withdrawn",
                    "borough": "BROOKLYN",
                    "block": "1",
                    "lot": "2",
                    "bin": "3000002",
                    "house_no": "3",
                    "street_name": "MAIN STREET",
                    "filing_date": "2025-08-01",
                    "first_permit_date": None,
                    "proposed_dwelling_units": "NONE",
                },
            ]
        )  # fmt: skip
    )
    homes = now.set_index("record_key").proposed_homes
    assert homes["a"] == 20 and pd.isna(homes["b"])  # "NONE" is missing, not zero
    database = sources.jobs_from_housing_database(
        pd.DataFrame(
            [
                {
                    "record_key": "c",
                    "job_number": "321590408",
                    "boro": "3",
                    "bin": "3000003",
                    "bbl": "3000010003",
                    "addressnum": "5",
                    "addressst": "MAIN STREET",
                    "job_status": "3. Permitted for Construction",
                    "datefiled": "2020-05-01",
                    "datepermit": "2023-08-31",
                    "hpd_id": None,
                    "classaprop": "12.0",
                }
            ]
        )  # fmt: skip
    )
    assert database.proposed_homes.tolist() == [12]
    # Each source names the borough its own way: a name in the building department's systems,
    # a digit in the Housing Database.
    assert now.borough.tolist() == [3, 3] and database.borough.tolist() == [3]
    old = database.assign(
        record_key="d", job_number="999", filed=pd.Timestamp("2009-03-01"), permit=pd.NaT
    )
    # An older record of a recent job stays, so the job keeps its earliest filing date.
    early = database.assign(record_key="e", filed=pd.Timestamp("2012-01-05"), permit=pd.NaT)
    stored = link.new_building_jobs(pd.concat([now, database, old, early], ignore_index=True))
    assert set(link.JOB_COLUMNS) <= set(stored.columns)
    assert stored.set_index("record_key").loc["b", "is_withdrawn"]
    # Jobs filed and permitted before Fiscal Year 2014 are never shown, so they aren't stored.
    assert sorted(stored.record_key) == ["a", "b", "c", "e"]


def test_legacy_jobs_keep_their_borough():
    legacy = sources.jobs_from_legacy(
        pd.DataFrame(
            [
                {
                    "record_key": "f",
                    "job__": "520000001",
                    "borough": "STATEN ISLAND",
                    "block": "1",
                    "lot": "1",
                    "bin__": "5000001",
                    "house__": "1",
                    "street_name": "MAIN STREET",
                    "job_status": "R",
                    "job_status_descrp": "PERMIT ISSUED - ENTIRE JOB/WORK",
                    "pre__filing_date": "01/05/2020",
                    "fully_permitted": "06/01/2020",
                    "proposed_dwelling_units": "4",
                },
                {
                    "record_key": "g",
                    "job__": "120000002",
                    "borough": "",
                    "block": "1",
                    "lot": "2",
                    "bin__": "1000002",
                    "house__": "2",
                    "street_name": "MAIN STREET",
                    "job_status": "R",
                    "job_status_descrp": "PERMIT ISSUED - ENTIRE JOB/WORK",
                    "pre__filing_date": "01/05/2020",
                    "fully_permitted": None,
                    "proposed_dwelling_units": "2",
                },
            ]
        )  # fmt: skip
    )
    boroughs = legacy.set_index("record_key").borough
    assert boroughs["f"] == 5 and pd.isna(boroughs["g"])  # a blank borough stays unknown
