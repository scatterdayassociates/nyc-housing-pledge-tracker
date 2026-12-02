import csv
import json
from decimal import Decimal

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


def test_district_codes():
    assert seeds.is_community_district(318) and seeds.is_community_district(503)
    assert not seeds.is_community_district(164) and not seeds.is_community_district(504)
