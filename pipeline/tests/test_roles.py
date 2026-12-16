"""The web app's database roles (db/roles.sql) can do what the site needs and nothing more.

Each test creates the roles inside its own transaction, which the conn fixture rolls back, so the
test server keeps no roles afterwards."""

import psycopg
import pytest
from test_fixtures import SAVE_SQL

from pipeline.settings import REPO_ROOT

ROLES_SQL = (REPO_ROOT / "db" / "roles.sql").read_text()


def _refused(conn, sql, params=None):
    # The savepoint rolls back the refused statement, so the test's transaction carries on.
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with conn.transaction():
            conn.execute(sql, params)


def test_web_reader_reads_the_marts_and_counting_rules_only(conn):
    conn.execute(ROLES_SQL)
    marts = [
        r[0] for r in conn.execute("select matviewname from pg_matviews where schemaname = 'mart'")
    ]
    assert len(marts) > 10
    conn.execute("set local role web_reader")
    for name in marts:
        conn.execute(f"select * from mart.{name} limit 1")
    conn.execute("select * from core.counting_rules limit 1")
    _refused(conn, "select * from raw.records limit 1")
    _refused(conn, "select * from core.projects limit 1")
    _refused(conn, "select * from core.link_review_queue limit 1")
    _refused(conn, SAVE_SQL, ("accept", "Web", None, "x", "y", "z"))


def test_link_reviewer_reads_the_queue_and_saves_decisions_only(conn):
    conn.execute(ROLES_SQL)
    conn.execute("set local role link_reviewer")
    conn.execute("select * from core.link_review_queue limit 1")
    # The page's save statement: permission is checked even when no queued link matches.
    assert conn.execute(SAVE_SQL, ("accept", "Reviewer", None, "x", "y", "z")).fetchall() == []
    _refused(conn, "select * from raw.records limit 1")
    _refused(conn, "select * from mart.meta limit 1")
    _refused(conn, "update core.link_reviews set note = 'changed'")
    _refused(conn, "delete from core.link_reviews")


def test_roles_can_be_set_up_twice(conn):
    conn.execute(ROLES_SQL)
    conn.execute(ROLES_SQL)
    names = {r[0] for r in conn.execute("select rolname from pg_roles where not rolcanlogin")}
    assert {"web_reader", "link_reviewer"} <= names
