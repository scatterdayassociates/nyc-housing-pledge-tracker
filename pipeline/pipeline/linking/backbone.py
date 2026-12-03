"""One core.projects row per housing agency project, one core.buildings row per building."""

from __future__ import annotations

import re

import pandas as pd

from pipeline.linking import keys

INCOME_BANDS = {
    "homes_0_30_ami": "extremely_low_income_units",
    "homes_31_50_ami": "very_low_income_units",
    "homes_51_80_ami": "low_income_units",
    "homes_81_120_ami": "moderate_income_units",
    "homes_121_165_ami": "middle_income_units",
}


def channel_and_rule(
    program_group: str | None, tax_benefit: str | None, is_new_construction: bool
) -> tuple[str, str | None]:
    """Channel from the program group; counting rule for new construction only."""
    program = program_group.strip() if isinstance(program_group, str) else ""
    benefit = tax_benefit.strip().upper() if isinstance(tax_benefit, str) else ""
    if program in ("Multifamily Finance Program", "Small Homes Program"):
        return "city_financed", "city_financed_new" if is_new_construction else None
    if program == "Multifamily Incentives Program":
        if not is_new_construction:
            return "required_share", None
        if benefit in ("421A", "485-X", "485X"):
            return "required_share", "tax_incentive_421a_485x"
        if benefit in ("467-M", "467M"):
            return "required_share", "office_conversion_467m"
        return "required_share", "inclusionary_housing"
    if program == "Homeowner Assistance Program":
        return "city_financed", "down_payment_assistance" if is_new_construction else None
    return "unknown", None


def community_district(board: str | None) -> int | None:
    """'MN-09' becomes 109."""
    if not board:
        return None
    match = re.fullmatch(r"\s*(MN|BX|BK|QN|SI)-?(\d{1,2})\s*", board.upper())
    if not match:
        return None
    return keys.BOROUGH_CODES[match.group(1)] * 100 + int(match.group(2))


def _int(value) -> int | None:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def build_buildings(raw: pd.DataFrame, lot_map: pd.DataFrame) -> pd.DataFrame:
    from pipeline.linking.sources import base_lot

    df = raw.copy()
    confidential = df.project_name.fillna("").str.upper().eq("CONFIDENTIAL")
    # The same building appears under each project that financed it, so the key carries both.
    building_id = [
        f"hpd-{p}-{b}" if isinstance(b, str) and b.strip() else f"hpd-{p}-row-{r}"
        for p, b, r in zip(df.project_id, df.building_id, df.record_key, strict=True)
    ]
    out = pd.DataFrame(
        {
            "building_id": building_id,
            "project_id": "hpd-" + df.project_id,
            "hpd_project_id": df.project_id,
            "hpd_building_id": df.building_id,
            "name": df.project_name,
            "bin": df.bin.map(keys.clean_bin),
            "bbl": df.bbl.map(keys.clean_bbl),
            "borough": df.borough.map(keys.borough_code),
            "house_number": df.house_number.where(~confidential),
            "street_name": df.street_name.where(~confidential),
            "address_key": [
                None if c else keys.address_key(b, h, s)
                for c, b, h, s in zip(
                    confidential, df.borough, df.house_number, df.street_name, strict=True
                )
            ],
            "start_date": df.project_start_date.map(keys.parse_date),
            "completion_date": df.building_completion_date.map(keys.parse_date),
            "is_new_construction": df.reporting_construction_type.eq("New Construction"),
            "is_confidential": confidential,
            "community_district": df.community_board.map(community_district),
            "council_district": df.council_district.map(_int),
            "total_homes": df.total_units.map(_int),
            "counted_homes": df.all_counted_units.map(_int),
        }
    )
    for column, source in INCOME_BANDS.items():
        out[column] = df[source].map(_int)
    out["base_bbl"] = base_lot(out.bbl, lot_map)
    out["address"] = [
        f"{h} {s}" if isinstance(h, str) and isinstance(s, str) else None
        for h, s in zip(out.house_number, out.street_name, strict=True)
    ]
    return out


def _mode(series: pd.Series):
    values = series.dropna()
    return values.mode().iloc[0] if len(values) else None


def build_projects(projects_raw: pd.DataFrame, buildings: pd.DataFrame) -> pd.DataFrame:
    p = projects_raw.copy()
    p["project_id"] = "hpd-" + p.project_id
    homes = buildings.groupby("project_id").agg(
        total_homes=("total_homes", "sum"),
        counted_homes=("counted_homes", "sum"),
        borough=("borough", _mode),
        community_district=("community_district", _mode),
        council_district=("council_district", _mode),
        **{c: (c, "sum") for c in INCOME_BANDS},
    )
    # A project is new construction when most of its counted homes are in new buildings.
    weighted = buildings.assign(
        nc_homes=buildings.counted_homes.fillna(0) * buildings.is_new_construction,
        all_homes=buildings.counted_homes.fillna(0),
        any_nc=buildings.is_new_construction,
    ).groupby("project_id")
    share = weighted.nc_homes.sum() / weighted.all_homes.sum().replace(0, pd.NA)
    is_nc = share.fillna(weighted.any_nc.mean()).astype(float) >= 0.5
    p = p.merge(homes, left_on="project_id", right_index=True, how="left")
    p["is_new_construction"] = p.project_id.map(is_nc).fillna(False).astype(bool)
    channels = [
        channel_and_rule(g, b, nc)
        for g, b, nc in zip(
            p.program_group, p.planned_tax_benefit, p.is_new_construction, strict=True
        )
    ]
    p["channel"] = [c for c, _ in channels]
    p["rule_id"] = [r for _, r in channels]
    p["start_date"] = p.project_start_date.map(keys.parse_date)
    p["completion_date"] = p.project_completion_date.map(keys.parse_date)
    p["name"] = p.project_name
    p["source"] = "hpd"
    p["is_candidate"] = False
    p["homes_are_estimated"] = False
    p["public_land"] = None
    return p
