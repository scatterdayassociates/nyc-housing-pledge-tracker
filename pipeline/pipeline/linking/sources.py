"""Read the raw rows linking needs into pandas tables with cleaned keys and dates.

Each loader selects only the fields it uses, so the whole set fits in memory.
"""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd
import psycopg

from pipeline.linking import keys

JOB_DATASETS = ("dob_now_filings", "dob_legacy_filings", "housing_database")
CERTIFICATE_DATASETS = ("dob_now_certificates", "dob_legacy_certificates")


def _fetch(conn: psycopg.Connection, dataset_key: str, fields: list[str]) -> pd.DataFrame:
    columns = ", ".join(f"payload->>'{f}' as \"{f}\"" for f in fields)
    sql = (
        f"select record_key, {columns} from raw.records "
        "where dataset_key = %s and missing_since is null order by record_key"
    )
    with conn.cursor() as cur:
        cur.execute(sql, (dataset_key,))
        rows = cur.fetchall()
    return pd.DataFrame(rows, columns=["record_key", *fields])


def _dates(series: pd.Series) -> pd.Series:
    return series.map(keys.parse_date)


@dataclass
class Sources:
    hpd_buildings: pd.DataFrame
    hpd_projects: pd.DataFrame
    lot_map: pd.DataFrame
    jobs: pd.DataFrame
    certificates: pd.DataFrame
    landuse: pd.DataFrame
    landuse_lots: pd.DataFrame
    reviews: pd.DataFrame
    review_lots: pd.DataFrame
    lottery_buildings: pd.DataFrame


# ---------------------------------------------------------------------------- lot map


def build_lot_map(billing: pd.DataFrame, units: pd.DataFrame) -> pd.DataFrame:
    """(bbl, base_bbl, source). Billing lots first; a lot listed twice keeps its lowest base lot."""
    frames = []
    for frame, key_column, source in (
        (billing, "condo_billing_bbl", "condo_billing"),
        (units, "unit_bbl", "condo_units"),
    ):
        mapped = pd.DataFrame(
            {
                "bbl": frame[key_column].map(keys.clean_bbl),
                "base_bbl": frame["condo_base_bbl"].map(keys.clean_bbl),
                "source": source,
            }
        ).dropna(subset=["bbl", "base_bbl"])
        frames.append(mapped[mapped.bbl != mapped.base_bbl])
    combined = pd.concat(frames, ignore_index=True)
    combined = combined.sort_values(["bbl", "source", "base_bbl"])
    return combined.drop_duplicates("bbl", keep="first").reset_index(drop=True)


def base_lot(series: pd.Series, lot_map: pd.DataFrame) -> pd.Series:
    """Map each tax lot to its base lot; lots not in the map are their own base."""
    mapping = dict(zip(lot_map.bbl, lot_map.base_bbl, strict=True))
    return series.map(lambda v: mapping.get(v, v) if v else None)


# ---------------------------------------------------------------------------- jobs


def _homes(series: pd.Series) -> pd.Series:
    """Proposed homes as whole numbers; blanks and text such as "NONE" become missing."""
    return pd.to_numeric(series, errors="coerce").round().astype("Int64")


def jobs_from_now(raw: pd.DataFrame) -> pd.DataFrame:
    """One row per job from the newer system. The representative record is the initial
    filing (-I1) or, without one, the earliest document; dates are the earliest across documents."""
    df = raw.copy()
    df["job_number"] = df.job_filing_number.map(keys.job_number)
    df["filed"] = _dates(df.filing_date)
    df["permit"] = _dates(df.first_permit_date)
    df["homes"] = _homes(df.proposed_dwelling_units)
    df["is_initial"] = df.job_filing_number.fillna("").str.upper().str.endswith("-I1")
    df = df.dropna(subset=["job_number"])
    df = df.sort_values(["job_number", "is_initial", "filed"], ascending=[True, False, True])
    first = df.drop_duplicates("job_number", keep="first").set_index("job_number")
    dates = df.groupby("job_number").agg(filed=("filed", "min"), permit=("permit", "min"))
    out = pd.DataFrame(
        {
            "dataset_key": "dob_now_filings",
            "record_key": first.record_key,
            "borough": first.borough.map(keys.borough_code).astype("Int64"),
            "bin": first.bin.map(keys.clean_bin),
            "bbl": [
                keys.bbl(b, bl, lo)
                for b, bl, lo in zip(first.borough, first.block, first.lot, strict=True)
            ],
            "filed": dates.filed,
            "permit": dates.permit,
            "withdrawn": first.filing_status.fillna("").str.contains("Withdrawn"),
            "proposed_homes": first.homes,
            "hpd_id": None,
            "address_key": [
                keys.address_key(b, h, s)
                for b, h, s in zip(first.borough, first.house_no, first.street_name, strict=True)
            ],
        }
    )
    return out.reset_index()


def jobs_from_legacy(raw: pd.DataFrame) -> pd.DataFrame:
    df = raw.copy()
    out = pd.DataFrame(
        {
            "job_number": df.job__.map(keys.job_number),
            "dataset_key": "dob_legacy_filings",
            "record_key": df.record_key,
            "borough": df.borough.map(keys.borough_code).astype("Int64"),
            "bin": df.bin__.map(keys.clean_bin),
            "bbl": [
                keys.bbl(b, bl, lo) for b, bl, lo in zip(df.borough, df.block, df.lot, strict=True)
            ],
            "filed": _dates(df.pre__filing_date),
            "permit": _dates(df.fully_permitted),
            # The older system has no withdrawn status; the Housing Database marks those jobs.
            "withdrawn": df.job_status_descrp.fillna("").str.upper().str.contains("WITHDRAWN"),
            "proposed_homes": _homes(df.proposed_dwelling_units),
            "hpd_id": None,
            "address_key": [
                keys.address_key(b, h, s)
                for b, h, s in zip(df.borough, df.house__, df.street_name, strict=True)
            ],
        }
    )
    return out.dropna(subset=["job_number"]).drop_duplicates("job_number").reset_index(drop=True)


def jobs_from_housing_database(raw: pd.DataFrame) -> pd.DataFrame:
    df = raw.copy()
    hpd_id = df.hpd_id.where(df.hpd_id.fillna("").str.contains("/"))
    out = pd.DataFrame(
        {
            "job_number": df.job_number.map(keys.job_number),
            "dataset_key": "housing_database",
            "record_key": df.record_key,
            "borough": df.boro.map(keys.borough_code).astype("Int64"),
            "bin": df.bin.map(keys.clean_bin),
            "bbl": df.bbl.map(keys.clean_bbl),
            "filed": _dates(df.datefiled),
            "permit": _dates(df.datepermit),
            "withdrawn": df.job_status.fillna("").str.contains("Withdrawn"),
            "proposed_homes": _homes(df.classaprop),
            "hpd_id": hpd_id,
            "address_key": [
                keys.address_key(b, h, s)
                for b, h, s in zip(df.boro, df.addressnum, df.addressst, strict=True)
            ],
        }
    )
    return out.dropna(subset=["job_number"]).reset_index(drop=True)


# ---------------------------------------------------------------------------- certificates


def certificates_from_now(raw: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "dataset_key": "dob_now_certificates",
            "record_key": raw.record_key,
            "bin": raw.bin.map(keys.clean_bin),
            "job_number": raw.job_filing_name.map(keys.job_number),
            "issued": _dates(raw.c_of_o_issuance_date),
            "is_final": raw.c_of_o_filing_type.fillna("") == "Final",
        }
    )


def certificates_from_legacy(raw: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "dataset_key": "dob_legacy_certificates",
            "record_key": raw.record_key,
            "bin": raw.bin.fillna(raw.bin_number).map(keys.clean_bin),
            "job_number": raw.job_number.map(keys.job_number),
            "issued": _dates(raw.c_o_issue_date),
            "is_final": raw.issue_type.fillna("") == "Final",
        }
    )


# ---------------------------------------------------------------------------- land use


def landuse_table(raw: pd.DataFrame) -> pd.DataFrame:
    df = raw.copy()
    text = (df.actions.fillna("") + " " + df.ulurp_numbers.fillna("")).str.upper()
    filed = _dates(df.app_filed_date)
    filed = filed.where(filed.notna(), _dates(df.certified_referred))
    filed = filed.where(filed.notna(), _dates(df.noticed_date))
    return pd.DataFrame(
        {
            "dataset_key": "landuse_projects",
            "record_key": df.record_key,
            "landuse_id": df.project_id,
            "name": df.project_name,
            "brief": df.project_brief,
            "borough": df.borough,
            "community_district": df.community_district,
            "status": df.project_status.fillna(""),
            "filed": filed,  # for link windows: falls back to certification or notice
            "app_filed": _dates(df.app_filed_date),  # the filing date itself, for milestones
            "certified": _dates(df.certified_referred),
            "approved": _dates(df.approval_date),
            "completed": _dates(df.completed_date),
            "ceqr_number": df.ceqr_number.fillna("").str.strip().str.upper().replace("", None),
            "is_rezoning": text.str.contains(r"\bZM|ZM\b|\bZR|ZR\b|\d+ZM|\d+ZR", regex=True),
            "applicant": df.primary_applicant.fillna(""),
            "lead_agency": df.ceqr_leadagency.fillna(""),
            "mih": df.mih_flag.fillna("").str.lower() == "true",
        }
    )


def landuse_lots_table(raw: pd.DataFrame, lot_map: pd.DataFrame) -> pd.DataFrame:
    lots = [
        keys.bbl(vb or ub, vbl or ubl, vl or ul)
        for vb, vbl, vl, ub, ubl, ul in zip(
            raw.validated_borough,
            raw.validated_block,
            raw.validated_lot,
            raw.unverified_borough,
            raw.unverified_block,
            raw.unverified_lot,
            strict=True,
        )
    ]
    df = pd.DataFrame({"landuse_id": raw.project_id, "bbl": lots}).dropna()
    df["base_bbl"] = base_lot(df.bbl, lot_map)
    return df.drop_duplicates(["landuse_id", "base_bbl"]).reset_index(drop=True)


# ---------------------------------------------------------------------------- reviews


def reviews_table(projects: pd.DataFrame, milestones: pd.DataFrame) -> pd.DataFrame:
    m = milestones.copy()
    m["ceqr"] = m.ceqr.fillna("").str.strip().str.upper()
    m["date"] = _dates(m.milestone_date)
    first = m.dropna(subset=["date"]).groupby("ceqr").date.min()
    ended = m[m.milestone_name.isin(["Withdrawn", "Terminated"])].ceqr.unique()
    df = pd.DataFrame(
        {
            "dataset_key": "review_projects",
            "record_key": projects.record_key,
            "ceqr": projects.ceqr.fillna("").str.strip().str.upper(),
            "name": projects.project_name,
            "description": projects.project_description,
            "lead_agency": projects.lead_agency.fillna(""),
            "borough": projects.borough,
        }
    )
    df["first_date"] = df.ceqr.map(first)
    df["ended"] = df.ceqr.isin(ended)
    return df[df.ceqr != ""].drop_duplicates("ceqr").reset_index(drop=True)


def review_lots_table(raw: pd.DataFrame, lot_map: pd.DataFrame) -> pd.DataFrame:
    lots = [
        keys.bbl(cd, bl, lo)
        for cd, bl, lo in zip(raw.community_district, raw.block, raw.lot, strict=True)
    ]
    df = pd.DataFrame({"ceqr": raw.ceqr.fillna("").str.strip().str.upper(), "bbl": lots}).dropna()
    df["base_bbl"] = base_lot(df.bbl, lot_map)
    return df.drop_duplicates(["ceqr", "base_bbl"]).reset_index(drop=True)


# ---------------------------------------------------------------------------- lotteries


def lottery_buildings_table(
    buildings: pd.DataFrame, lotteries: pd.DataFrame, lot_map: pd.DataFrame
) -> pd.DataFrame:
    opened = dict(zip(lotteries.lottery_id, _dates(lotteries.lottery_start_date), strict=True))
    df = pd.DataFrame(
        {
            "dataset_key": "lottery_buildings",
            "record_key": buildings.record_key,
            "lottery_id": buildings.lottery_id,
            "hpd_building_id": buildings.hpd_building_id,
            "bbl": buildings.address_bbl.map(keys.clean_bbl),
            "bin": buildings.address_buildingidentificationnumber.map(keys.clean_bin),
            "address_key": [
                keys.address_key(b, h, s)
                for b, h, s in zip(
                    buildings.borough, buildings.house_number, buildings.street_name, strict=True
                )
            ],
            "name": buildings.lottery_name,
        }
    )
    df["base_bbl"] = base_lot(df.bbl, lot_map)
    df["opened"] = df.lottery_id.map(opened)
    return df


# ---------------------------------------------------------------------------- all


HPD_BUILDING_FIELDS = [
    "project_id", "building_id", "project_name", "project_start_date",
    "project_completion_date", "building_completion_date", "reporting_construction_type",
    "borough", "house_number", "street_name", "bin", "bbl", "community_board",
    "council_district", "total_units", "all_counted_units", "extremely_low_income_units",
    "very_low_income_units", "low_income_units", "moderate_income_units",
    "middle_income_units", "other_income_units",
]  # fmt: skip
HPD_PROJECT_FIELDS = [
    "project_id", "project_name", "program_group", "planned_tax_benefit",
    "project_start_date", "project_completion_date",
]  # fmt: skip


def load(conn: psycopg.Connection) -> Sources:
    lot_map = build_lot_map(
        _fetch(conn, "condo_billing", ["condo_billing_bbl", "condo_base_bbl"]),
        _fetch(conn, "condo_units", ["unit_bbl", "condo_base_bbl"]),
    )
    jobs = pd.concat(
        [
            jobs_from_now(
                _fetch(
                    conn,
                    "dob_now_filings",
                    [
                        "job_filing_number",
                        "filing_status",
                        "borough",
                        "block",
                        "lot",
                        "bin",
                        "house_no",
                        "street_name",
                        "filing_date",
                        "first_permit_date",
                        "proposed_dwelling_units",
                    ],
                )  # fmt: skip
            ),
            jobs_from_legacy(
                _fetch(
                    conn,
                    "dob_legacy_filings",
                    [
                        "job__",
                        "borough",
                        "block",
                        "lot",
                        "bin__",
                        "house__",
                        "street_name",
                        "job_status",
                        "job_status_descrp",
                        "pre__filing_date",
                        "fully_permitted",
                        "proposed_dwelling_units",
                    ],
                )  # fmt: skip
            ),
            jobs_from_housing_database(
                _fetch(
                    conn,
                    "housing_database",
                    [
                        "job_number",
                        "boro",
                        "bin",
                        "bbl",
                        "addressnum",
                        "addressst",
                        "job_status",
                        "datefiled",
                        "datepermit",
                        "hpd_id",
                        "classaprop",
                    ],
                )  # fmt: skip
            ),
        ],
        ignore_index=True,
    )
    jobs["base_bbl"] = base_lot(jobs.bbl, lot_map)
    certificates = pd.concat(
        [
            certificates_from_now(
                _fetch(
                    conn,
                    "dob_now_certificates",
                    ["bin", "job_filing_name", "c_of_o_issuance_date", "c_of_o_filing_type"],
                )
            ),
            certificates_from_legacy(
                _fetch(
                    conn,
                    "dob_legacy_certificates",
                    ["bin", "bin_number", "job_number", "c_o_issue_date", "issue_type"],
                )
            ),
        ],
        ignore_index=True,
    )
    landuse = landuse_table(
        _fetch(
            conn,
            "landuse_projects",
            [
                "project_id",
                "project_name",
                "project_brief",
                "borough",
                "community_district",
                "project_status",
                "app_filed_date",
                "certified_referred",
                "noticed_date",
                "approval_date",
                "completed_date",
                "ceqr_number",
                "actions",
                "ulurp_numbers",
                "primary_applicant",
                "ceqr_leadagency",
                "mih_flag",
            ],
        )  # fmt: skip
    )
    landuse_lots = landuse_lots_table(
        _fetch(
            conn,
            "landuse_lots",
            [
                "project_id",
                "validated_borough",
                "validated_block",
                "validated_lot",
                "unverified_borough",
                "unverified_block",
                "unverified_lot",
            ],
        ),  # fmt: skip
        lot_map,
    )
    reviews = reviews_table(
        _fetch(
            conn,
            "review_projects",
            ["ceqr", "project_name", "project_description", "lead_agency", "borough"],
        ),
        _fetch(conn, "review_milestones", ["ceqr", "milestone_name", "milestone_date"]),
    )
    review_lots = review_lots_table(
        _fetch(conn, "review_locations", ["ceqr", "block", "lot", "community_district"]), lot_map
    )
    lottery_buildings = lottery_buildings_table(
        _fetch(
            conn,
            "lottery_buildings",
            [
                "lottery_id",
                "hpd_building_id",
                "address_bbl",
                "address_buildingidentificationnumber",
                "borough",
                "house_number",
                "street_name",
                "lottery_name",
            ],
        ),  # fmt: skip
        _fetch(conn, "lotteries", ["lottery_id", "lottery_start_date"]),
        lot_map,
    )
    return Sources(
        hpd_buildings=_fetch(conn, "hpd_production_buildings", HPD_BUILDING_FIELDS),
        hpd_projects=_fetch(conn, "hpd_production_projects", HPD_PROJECT_FIELDS),
        lot_map=lot_map,
        jobs=jobs,
        certificates=certificates,
        landuse=landuse,
        landuse_lots=landuse_lots,
        reviews=reviews,
        review_lots=review_lots,
        lottery_buildings=lottery_buildings,
    )
