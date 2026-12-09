"""The SQL fiscal-year helpers agree with the Python helper (CLAUDE.md data rules)."""

from datetime import date, timedelta

from pipeline.fiscal import fiscal_year


def test_sql_fiscal_year_matches_python_for_every_day_2013_to_2037(conn):
    rows = conn.execute(
        "select d::date, core.fiscal_year(d::date) "
        "from generate_series(date '2013-01-01', date '2037-12-31', interval '1 day') d"
    ).fetchall()
    assert len(rows) == (date(2037, 12, 31) - date(2013, 1, 1)).days + 1
    assert [fy for _, fy in rows] == [fiscal_year(d) for d, _ in rows]


def test_sql_first_and_last_days_bound_each_fiscal_year(conn):
    for year in range(2014, 2038):
        first, last = conn.execute(
            "select core.fiscal_year_start(%s), core.fiscal_year_end(%s)", (year, year)
        ).fetchone()
        assert fiscal_year(first) == fiscal_year(last) == year
        assert fiscal_year(first - timedelta(days=1)) == year - 1
        assert fiscal_year(last + timedelta(days=1)) == year + 1
    assert conn.execute("select core.fiscal_year_start(2027)").fetchone()[0] == date(2026, 7, 1)
