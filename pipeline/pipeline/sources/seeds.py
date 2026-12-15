"""Load the hand-checked seed files into their core tables.

Each table is rebuilt from its file in one transaction, so the table always matches the file.
"""

from __future__ import annotations

import csv
import json
import re
from datetime import date
from pathlib import Path

import psycopg
import yaml

from pipeline.settings import REPO_ROOT

SEEDS_DIR = REPO_ROOT / "seeds"
BOROUGHS = {1: "Manhattan", 2: "Bronx", 3: "Brooklyn", 4: "Queens", 5: "Staten Island"}
# Highest community district number in each borough. Higher codes in the boundary file
# (such as 164 for Central Park or 480 to 484 for airports and parks) are joint interest areas.
DISTRICTS_PER_BOROUGH = {1: 12, 2: 12, 3: 18, 4: 14, 5: 3}


def _blank_to_none(value: str | None):
    return None if value is None or value.strip() == "" else value


def _number(value: str | None):
    value = _blank_to_none(value)
    if value is None:
        return None
    number = float(value)
    return int(number) if number.is_integer() else number


def _counts_value(value) -> str:
    # YAML 1.1 reads a bare yes or no as a boolean; the table stores the words.
    if value is True:
        return "yes"
    if value is False:
        return "no"
    return str(value)


def counting_rules_rows(seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    data = yaml.safe_load((seeds_dir / "counting_rules.yaml").read_text())
    last_checked = data["last_checked"]
    if isinstance(last_checked, str):
        last_checked = date.fromisoformat(last_checked)
    return [
        (
            rule["rule_id"],
            rule["program"],
            rule["channel"],
            _counts_value(rule["counts"]),
            rule.get("counts_when"),
            rule["confidence"],
            rule["basis"],
            list(rule.get("sources") or []),
            last_checked,
        )
        for rule in data["rules"]
    ]


def targets_rows(seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    """(metric, fiscal_year, value, kind, note, source_url) for every figure in targets.yaml."""
    data = yaml.safe_load((seeds_dir / "targets.yaml").read_text())
    rows: list[tuple] = []
    for goal in data["goals"]:
        rows.append(
            (
                goal["metric"],
                None,
                goal["value"],
                goal["kind"],
                goal.get("note"),
                goal.get("source_url"),
            )
        )
    for step in data["ramp"]:
        rows.append(
            (
                "new_affordable",
                step["fiscal_year"],
                step["value"],
                step["kind"],
                step.get("note"),
                data["ramp_source_url"],
            )
        )
    for step in data.get("city_financed", []):
        rows.append(
            (
                "city_financed",
                step["fiscal_year"],
                step["value"],
                step["kind"],
                step.get("note"),
                data["ramp_source_url"],
            )
        )
    for item in data.get("other_commitments", []):
        for fiscal_year in item.get("fiscal_years") or [None]:
            rows.append(
                (
                    item["metric"],
                    fiscal_year,
                    item["value"],
                    item["kind"],
                    item.get("note"),
                    data["ramp_source_url"],
                )
            )
    for line in data.get("reference_lines", []):
        rows.append((line["metric"], None, line["value"], line["kind"], line.get("note"), None))
    return rows


def ramp_total(seeds_dir: Path = SEEDS_DIR) -> tuple[int, int]:
    """(sum of the yearly ramp, the file's ramp_total_check)."""
    data = yaml.safe_load((seeds_dir / "targets.yaml").read_text())
    return sum(step["value"] for step in data["ramp"]), data["ramp_total_check"]


def _csv_rows(path: Path) -> list[dict]:
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle))


MANAGEMENT_REPORT = re.compile(
    r"^(Preliminary )?Mayor's Management Report Fiscal Year (\d{4})$", re.IGNORECASE
)


def report_rank(report: str) -> int:
    """Order reports so the newest Mayor's Management Report ranks highest.

    The full report for a fiscal year ranks above that year's preliminary report, which ranks
    above every earlier edition. Any other document (an announcement, a press release) ranks 0,
    below every edition of the report: its figures are kept as earlier versions, never as the
    newest.
    """
    match = MANAGEMENT_REPORT.match(report.strip())
    if not match:
        return 0
    preliminary, year = match.groups()
    return int(year) * 10 + (0 if preliminary else 1)


def official_indicators_rows(seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    return [
        (
            int(r["fiscal_year"]),
            r["indicator"],
            _number(r["value"]),
            r["unit"],
            r["report"],
            r["source_url"],
            _blank_to_none(r["note"]),
            report_rank(r["report"]),
        )
        for r in _csv_rows(seeds_dir / "official_indicators.csv")
    ]


def published_benchmarks_rows(seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    return [
        (
            r["measure"],
            _number(r["value_low"]),
            _number(r["value_high"]),
            r["unit"],
            r["value_text"],
            r["kind"],
            r["source"],
            r["source_url"],
            _blank_to_none(r["note"]),
        )
        for r in _csv_rows(seeds_dir / "published_benchmarks.csv")
    ]


REFORM_COLUMNS = (
    "reform_id", "name", "stage", "target_measure", "baseline_measure", "target_days",
    "saving_days", "target_kind", "applies_to", "start_date", "start_basis", "is_tracked",
    "source", "source_url", "note",
)  # fmt: skip


def reforms_rows(seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    """One row per reform in reforms.yaml (decision 9)."""
    data = yaml.safe_load((seeds_dir / "reforms.yaml").read_text())
    rows = []
    for reform in data["reforms"]:
        values = {**reform}
        values["start_basis"] = " ".join(str(reform["start_basis"]).split())
        rows.append(tuple(values.get(column) for column in REFORM_COLUMNS))
    return rows


def is_community_district(code: int) -> bool:
    borough, number = divmod(code, 100)
    return borough in DISTRICTS_PER_BOROUGH and 1 <= number <= DISTRICTS_PER_BOROUGH[borough]


def district_name(code: int, neighborhoods: str | None = None) -> str:
    borough, number = divmod(code, 100)
    base = f"{BOROUGHS[borough]} Community District {number}"
    return f"{neighborhoods} ({base})" if neighborhoods else base


def district_targets(seeds_dir: Path = SEEDS_DIR) -> dict[int, tuple[int, int]]:
    """Each community district's 2030 targets: (all new homes, affordable homes).

    From the Fair Housing Growth Strategy final report (October 2026), pages 52 to 57. A file
    that is there must name every community district once, and no affordable target may be larger
    than its district's target for all new homes. No file means no targets yet.
    """
    path = seeds_dir / "district_targets.csv"
    if not path.exists():
        return {}
    targets: dict[int, tuple[int, int]] = {}
    for r in _csv_rows(path):
        code = int(r["community_district"])
        if not is_community_district(code):
            raise ValueError(f"district targets: {code} is not a community district")
        if code in targets:
            raise ValueError(f"district targets: {code} appears twice")
        total, affordable = int(r["target_total_2030"]), int(r["target_affordable_2030"])
        if not 0 < affordable <= total:
            raise ValueError(f"district targets: {code} has affordable {affordable} of {total}")
        targets[code] = (total, affordable)
    expected = sum(DISTRICTS_PER_BOROUGH.values())
    if len(targets) != expected:
        raise ValueError(f"district targets name {len(targets)} districts, not {expected}")
    return targets


def districts_rows(boundary_codes: list[int], seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    """(community_district, borough, name, fast_track, target_total_2030, target_affordable_2030)."""
    targets = district_targets(seeds_dir)
    fast_track = {
        int(r["community_district"]): r["neighborhoods"]
        for r in _csv_rows(seeds_dir / "fast_track_districts.csv")
    }
    codes = sorted({code for code in boundary_codes if is_community_district(code)})
    expected = sum(DISTRICTS_PER_BOROUGH.values())
    if len(codes) != expected:
        raise ValueError(
            f"expected {expected} community districts in the boundaries, found {len(codes)}"
        )
    missing = set(fast_track) - set(codes)
    if missing:
        raise ValueError(f"Fast Track districts not in the boundaries: {sorted(missing)}")
    return [
        (
            code,
            code // 100,
            district_name(code, fast_track.get(code)),
            code in fast_track,
            *targets.get(code, (None, None)),
        )
        for code in codes
    ]


def boundary_codes(conn: psycopg.Connection) -> list[int]:
    with conn.cursor() as cur:
        cur.execute(
            "select (payload->>'boro_cd')::numeric::int from raw.records "
            "where dataset_key = 'community_districts'"
        )
        return [row[0] for row in cur.fetchall()]


TABLES = {
    "counting_rules": (
        "core.counting_rules",
        "rule_id, program, channel, counts, counts_when, confidence, basis, sources, last_checked",
    ),
    "targets": ("core.targets", "metric, fiscal_year, value, kind, note, source_url"),
    "official_indicators": (
        "core.official_indicators",
        "fiscal_year, indicator, value, unit, report, source_url, note, report_rank",
    ),
    "published_benchmarks": (
        "core.published_benchmarks",
        "measure, value_low, value_high, unit, value_text, kind, source, source_url, note",
    ),
    "districts": (
        "core.districts",
        "community_district, borough, name, fast_track, target_total_2030, target_affordable_2030",
    ),
    "reforms": ("core.reforms", ", ".join(REFORM_COLUMNS)),
    "source_catalog": (
        "core.source_catalog",
        "source_key, kind, name, publisher, identifier, url, goes_to",
    ),
}

# The file behind each seed table, to name the document it was built from.
SEED_FILES = {
    "counting_rules": "counting_rules.yaml",
    "targets": "targets.yaml",
    "official_indicators": "official_indicators.csv",
    "published_benchmarks": "published_benchmarks.csv",
    "districts": "fast_track_districts.csv",
    "district_targets": "district_targets.csv",
    "reforms": "reforms.yaml",
}
SEED_NAMES = {
    "counting_rules": "Counting rules, checked by hand from published program rules",
    "published_benchmarks": "Published stage times, checked by hand from each cited report",
    "reforms": "Reform targets and start dates, drafted from each cited document",
}


def source_catalog_rows(seeds_dir: Path = SEEDS_DIR) -> list[tuple]:
    """Every source the site cites: datasets, documents entered by hand and the seed files."""
    from pipeline.catalog import PORTAL_PAGE, load_catalog, load_manual_sources

    path = seeds_dir / "datasets.yaml"
    rows = [
        (d.key, "dataset", d.name, d.publisher, d.identifier,
         PORTAL_PAGE.format(identifier=d.identifier), None)
        for d in load_catalog(path)
    ]  # fmt: skip
    documents = load_manual_sources(path)
    rows += [
        (d["key"], "document", d["name"], None, None, d["url"], d.get("goes_to")) for d in documents
    ]
    for seed, filename in SEED_FILES.items():
        source = next((d for d in documents if d.get("goes_to") == f"seeds/{filename}"), None)
        name = source["name"] if source else SEED_NAMES[seed]
        url = source["url"] if source else None
        rows.append((f"seed:{seed}", "seed", name, None, None, url, f"seeds/{filename}"))
    return rows


# Seed tables other tables point to: updated in place by key, so a reload never breaks the
# references (core.projects.rule_id). A rule removed from the file while projects still use it
# fails the load, as it should.
KEYED = {"counting_rules": "rule_id"}


def _replace_table(conn: psycopg.Connection, seed: str, rows: list[tuple]) -> int:
    table, columns = TABLES[seed]
    names = [c.strip() for c in columns.split(",")]
    placeholders = ", ".join(["%s"] * len(names))
    with conn.cursor() as cur:
        cur.execute(
            "insert into raw.dataset_runs (dataset_key, mode) values (%s, 'seed') returning run_id",
            (f"seed:{seed}",),
        )
        run_id = cur.fetchone()[0]
        key = KEYED.get(seed)
        if key:
            updates = ", ".join(f"{n} = excluded.{n}" for n in names if n != key)
            cur.executemany(
                f"insert into {table} ({columns}) values ({placeholders}) "
                f"on conflict ({key}) do update set {updates}",
                rows,
            )
            kept = [row[names.index(key)] for row in rows]
            cur.execute(f"delete from {table} where not ({key} = any(%s))", (kept,))
        else:
            cur.execute(f"delete from {table}")
            cur.executemany(f"insert into {table} ({columns}) values ({placeholders})", rows)
        cur.execute(
            "update raw.dataset_runs set status = 'success', finished_at = now(), "
            "rows_fetched = %s, rows_inserted = %s, rows_total = %s where run_id = %s",
            (len(rows), len(rows), len(rows), run_id),
        )
    return len(rows)


def load_seeds(conn: psycopg.Connection, seeds_dir: Path = SEEDS_DIR) -> dict[str, int]:
    """Rebuild every seed table. Districts need the community district boundaries in raw."""
    counts = {
        "counting_rules": _replace_table(conn, "counting_rules", counting_rules_rows(seeds_dir)),
        "targets": _replace_table(conn, "targets", targets_rows(seeds_dir)),
        "official_indicators": _replace_table(
            conn, "official_indicators", official_indicators_rows(seeds_dir)
        ),
        "published_benchmarks": _replace_table(
            conn, "published_benchmarks", published_benchmarks_rows(seeds_dir)
        ),
        "districts": _replace_table(
            conn, "districts", districts_rows(boundary_codes(conn), seeds_dir)
        ),
        "reforms": _replace_table(conn, "reforms", reforms_rows(seeds_dir)),
        "source_catalog": _replace_table(conn, "source_catalog", source_catalog_rows(seeds_dir)),
    }
    conn.commit()
    return counts


def _round_coordinates(value, digits: int):
    if isinstance(value, list):
        return [_round_coordinates(item, digits) for item in value]
    return round(value, digits) if isinstance(value, float) else value


def write_district_geojson(conn: psycopg.Connection, path: Path, digits: int = 5) -> int:
    """Write the 59 community district shapes as a static file for the web app."""
    with conn.cursor() as cur:
        cur.execute(
            "select d.community_district, d.name, d.fast_track, r.payload->'the_geom' "
            "from core.districts d join raw.records r on r.dataset_key = 'community_districts' "
            "and (r.payload->>'boro_cd')::numeric::int = d.community_district "
            "order by d.community_district"
        )
        features = [
            {
                "type": "Feature",
                "properties": {"community_district": code, "name": name, "fast_track": fast},
                "geometry": {
                    "type": geometry["type"],
                    "coordinates": _round_coordinates(geometry["coordinates"], digits),
                },
            }
            for code, name, fast, geometry in cur.fetchall()
        ]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":"))
    )
    return len(features)
