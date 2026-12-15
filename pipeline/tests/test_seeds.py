import csv
import json
from decimal import Decimal

import pytest
import yaml

from pipeline.sources import seeds
from pipeline.sources.seeds import SEEDS_DIR, TABLES


def _insert_boundaries(conn):
    codes = [
        b * 100 + n for b, top in seeds.DISTRICTS_PER_BOROUGH.items() for n in range(1, top + 1)
    ] + [164, 226, 355, 480, 595]  # joint interest areas that must be dropped
    for code in codes:
        geometry = {
            "type": "MultiPolygon",
            "coordinates": [[[[-73.123456789, 40.1], [-73.2, 40.2]]]],
        }
        conn.execute(
            "insert into raw.records (dataset_key, record_key, payload, payload_hash) "
            "values ('community_districts', %s, %s, 'x')",
            (str(code), json.dumps({"boro_cd": str(code), "the_geom": geometry})),
        )


def _table(conn, seed):
    table, columns = TABLES[seed]
    return sorted(
        conn.execute(f"select {columns} from {table}").fetchall(), key=lambda r: [str(v) for v in r]
    )


def _value(v):
    # Postgres returns numeric as Decimal and int columns as int; the files give int or float.
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, int | float | Decimal):
        return float(v)
    return v


def _normalize(rows):
    return sorted((tuple(_value(v) for v in r) for r in rows), key=lambda r: [str(v) for v in r])


def test_seed_tables_match_files_exactly(conn):
    _insert_boundaries(conn)
    counts = seeds.load_seeds(conn)

    for name, builder in [
        ("counting_rules", seeds.counting_rules_rows),
        ("targets", seeds.targets_rows),
        ("official_indicators", seeds.official_indicators_rows),
        ("published_benchmarks", seeds.published_benchmarks_rows),
        ("reforms", seeds.reforms_rows),
        ("source_catalog", seeds.source_catalog_rows),
    ]:
        assert _normalize(_table(conn, name)) == _normalize(builder()), name

    # Independent checks against the raw files, not the builders.
    rules = yaml.safe_load((SEEDS_DIR / "counting_rules.yaml").read_text())["rules"]
    assert counts["counting_rules"] == len(rules) == 12
    with (SEEDS_DIR / "official_indicators.csv").open() as f:
        assert counts["official_indicators"] == sum(1 for _ in csv.DictReader(f))
    with (SEEDS_DIR / "published_benchmarks.csv").open() as f:
        assert counts["published_benchmarks"] == sum(1 for _ in csv.DictReader(f))
    ramp = conn.execute(
        "select sum(value) from core.targets where metric = 'new_affordable' and fiscal_year is not null"
    ).fetchone()[0]
    assert ramp == 200_000

    districts = _table(conn, "districts")
    assert len(districts) == 59
    fast = {r[0]: r[2] for r in districts if r[3]}
    assert len(fast) == 12
    assert fast[310] == "Bay Ridge, Dyker Heights (Brooklyn Community District 10)"
    names = {r[0]: r[2] for r in districts}
    assert names[101] == "Manhattan Community District 1"

    # 2030 targets, checked against the Fair Housing Growth Strategy final report itself.
    targets = {r[0]: (r[4], r[5]) for r in districts}
    assert all(t != (None, None) for t in targets.values())
    assert targets[502] == (4605, 1150)  # the report's worked example, page 50
    assert targets[108] == (13515, 3380)  # the largest target, page 55
    # Each borough's district targets add up to its printed total, within the report's rounding
    # of every figure to the nearest 5.
    printed = {
        1: (87255, 21815),
        2: (53455, 13365),
        3: (106200, 26550),
        4: (83910, 20975),
        5: (16845, 4210),
    }
    for borough, (total, affordable) in printed.items():
        mine = [t for code, t in targets.items() if code // 100 == borough]
        assert abs(sum(t[0] for t in mine) - total) <= 10, borough
        assert abs(sum(t[1] for t in mine) - affordable) <= 10, borough


def test_ramp_total_matches_check():
    total, check = seeds.ramp_total()
    assert total == check == 200_000


def test_reloading_seeds_replaces_rather_than_appends(conn):
    _insert_boundaries(conn)
    seeds.load_seeds(conn)
    first = conn.execute("select count(*) from core.targets").fetchone()[0]
    seeds.load_seeds(conn)
    assert conn.execute("select count(*) from core.targets").fetchone()[0] == first


def test_district_geojson(conn, tmp_path):
    _insert_boundaries(conn)
    seeds.load_seeds(conn)
    path = tmp_path / "districts.geojson"
    assert seeds.write_district_geojson(conn, path) == 59
    data = json.loads(path.read_text())
    first_point = data["features"][0]["geometry"]["coordinates"][0][0][0]
    assert first_point == [-73.12346, 40.1]


def _write_targets(path, rows):
    with path.open("w") as f:
        f.write("community_district,target_total_2030,target_affordable_2030\n")
        f.writelines(f"{code},{total},{affordable}\n" for code, total, affordable in rows)


def test_district_targets_need_every_district_once_and_sensible_numbers(tmp_path):
    every = [
        (b * 100 + n, 1000, 250)
        for b, top in seeds.DISTRICTS_PER_BOROUGH.items()
        for n in range(1, top + 1)
    ]
    assert seeds.district_targets(tmp_path) == {}  # no file yet: no targets
    path = tmp_path / "district_targets.csv"
    _write_targets(path, every)
    assert len(seeds.district_targets(tmp_path)) == 59
    for bad, message in [
        (every[:-1], "58 districts"),
        (every + [every[0]], "appears twice"),
        (every[1:] + [(164, 1000, 250)], "not a community district"),
        (every[1:] + [(101, 1000, 1001)], "affordable 1001 of 1000"),
    ]:
        _write_targets(path, bad)
        with pytest.raises(ValueError, match=message):
            seeds.district_targets(tmp_path)


def test_district_codes():
    assert seeds.is_community_district(318) and seeds.is_community_district(503)
    assert not seeds.is_community_district(164) and not seeds.is_community_district(504)


def test_source_catalog_names_every_dataset_document_and_seed(conn):
    _insert_boundaries(conn)
    seeds.load_seeds(conn)
    rows = {r[0]: r for r in _table(conn, "source_catalog")}
    datasets = yaml.safe_load((SEEDS_DIR / "datasets.yaml").read_text())
    assert {d["key"] for d in datasets["datasets"]} <= set(rows)
    assert {d["key"] for d in datasets["manual_sources"]} <= set(rows)
    production = rows["hpd_production_buildings"]
    assert production[1:4] == (
        "dataset",
        "Affordable Housing Production by Building",
        "Department of Housing Preservation and Development",
    )
    assert production[5] == "https://data.cityofnewyork.us/d/hg8x-zxpr"
    # A seed built from a cited document carries that document's name and link.
    indicators = rows["seed:official_indicators"]
    assert indicators[2].startswith("Mayor's Management Report")
    assert indicators[5] == "https://www.nyc.gov/assets/operations/downloads/pdf/mmr2026/hpd.pdf"


def test_official_indicators_rank_the_newest_report_highest(conn):
    _insert_boundaries(conn)
    seeds.load_seeds(conn)
    ranks = dict(
        conn.execute("select distinct report, report_rank from core.official_indicators").fetchall()
    )
    assert ranks["Mayor's Management Report Fiscal Year 2026"] == 20261
    assert all(rank == 0 for report, rank in ranks.items() if "Management Report" not in report)


def test_reloading_seeds_keeps_the_counting_rules_projects_use(conn, tmp_path):
    import shutil

    import psycopg
    import pytest

    _insert_boundaries(conn)
    seeds.load_seeds(conn)
    conn.execute(
        "insert into core.projects (project_id, channel, rule_id, path, is_new_construction) "
        "values ('hpd-1', 'city_financed', 'city_financed_new', 'as_of_right', true)"
    )
    conn.commit()
    seeds.load_seeds(conn)  # a nightly reload while projects exist
    assert conn.execute("select count(*) from core.counting_rules").fetchone()[0] == 12

    # A rule dropped from the file while a project still uses it fails the load.
    copy = tmp_path / "seeds"
    shutil.copytree(SEEDS_DIR, copy)
    rules = yaml.safe_load((copy / "counting_rules.yaml").read_text())
    rules["rules"] = [r for r in rules["rules"] if r["rule_id"] != "city_financed_new"]
    (copy / "counting_rules.yaml").write_text(yaml.safe_dump(rules))
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        seeds.load_seeds(conn, copy)
    conn.rollback()


def test_reforms_name_existing_benchmarks_and_never_guess_a_start_date():
    data = yaml.safe_load((SEEDS_DIR / "reforms.yaml").read_text())["reforms"]
    with (SEEDS_DIR / "published_benchmarks.csv").open() as f:
        benchmarks = {r["measure"]: r for r in csv.DictReader(f)}
    stages = {"precertification", "land_use_review", "predevelopment", "permitting",
              "construction", "lease_up"}  # fmt: skip
    assert len(data) == 5
    for r in data:
        assert r["stage"] in stages, r["reform_id"]
        assert benchmarks[r["target_measure"]]["kind"] == "target", r["reform_id"]
        assert benchmarks[r["baseline_measure"]]["kind"] == "current", r["reform_id"]
        assert r["applies_to"] in ("all", "fast_track_districts", "publicly_financed")
        assert r["target_kind"] in ("cap", "saving")
        # A cap gives its days; a saving gives what it takes off the baseline.
        assert (r.get("target_days") is not None) == (r["target_kind"] == "cap"), r["reform_id"]
        assert (r.get("saving_days") is not None) == (r["target_kind"] == "saving"), r["reform_id"]
        assert r["source_url"].startswith("https://"), r["reform_id"]
        # Every start date, or its absence, is explained from the document.
        assert r["start_basis"].strip(), r["reform_id"]
        if r["start_date"] is None:
            assert r["start_basis"].startswith("No start date published"), r["reform_id"]
