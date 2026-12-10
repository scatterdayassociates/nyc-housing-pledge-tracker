import re
from urllib.parse import urlparse, urlunparse

import psycopg
import pytest

from pipeline.settings import REPO_ROOT, _read_env_file

MIGRATIONS = REPO_ROOT / "db" / "migrations"


def _test_database_url() -> str | None:
    import os

    return os.environ.get("TEST_DATABASE_URL") or _read_env_file(REPO_ROOT / ".env").get(
        "TEST_DATABASE_URL"
    )


def _up_sql(path) -> str:
    text = path.read_text()
    return re.split(r"^-- migrate:down", text, flags=re.M)[0].replace("-- migrate:up", "")


@pytest.fixture(scope="session")
def database_url():
    url = _test_database_url()
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    parsed = urlparse(url)
    name = parsed.path.lstrip("/")
    if not name.endswith("_test"):
        pytest.fail("TEST_DATABASE_URL must name a database ending in _test; it is wiped")
    admin = urlunparse(parsed._replace(path="/postgres"))
    try:
        with psycopg.connect(admin, autocommit=True) as conn:
            exists = conn.execute(
                "select 1 from pg_database where datname = %s", (name,)
            ).fetchone()
            if not exists:
                conn.execute(f'create database "{name}"')
    except psycopg.OperationalError as exc:
        pytest.skip(f"test database not reachable: {exc}")
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("drop schema if exists mart, core, raw cascade")
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            conn.execute(_up_sql(migration))
    return url


@pytest.fixture
def conn(database_url):
    with psycopg.connect(database_url) as connection:
        with connection.cursor() as cur:
            cur.execute("truncate raw.records, raw.record_history, raw.dataset_runs")
            cur.execute(
                "truncate core.link_reviews, core.stage_spans, core.milestones, "
                "core.project_links, core.buildings, core.projects, core.lot_map, "
                "core.new_building_jobs, core.reconciliation, core.forecast, "
                "core.bottleneck_measures, core.bottleneck_flags, core.reform_scorecard"
            )
        connection.commit()
        yield connection
        connection.rollback()
