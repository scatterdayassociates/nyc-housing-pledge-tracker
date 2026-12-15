from datetime import date, datetime

import pytest

from pipeline.fiscal import fiscal_quarter, fiscal_year


@pytest.mark.parametrize(
    ("d", "expected"),
    [
        (date(2026, 6, 30), 2026),
        (date(2026, 7, 1), 2027),
        (date(2027, 1, 1), 2027),
        (date(2036, 6, 30), 2036),
        (date(2036, 7, 1), 2037),
        (date(2025, 12, 31), 2026),
        (datetime(2026, 6, 30, 23, 59, 59), 2026),
        (datetime(2026, 7, 1, 0, 0, 0), 2027),
    ],
)
def test_fiscal_year_edges(d, expected):
    assert fiscal_year(d) == expected


def test_rejects_non_dates():
    with pytest.raises(TypeError):
        fiscal_year("2026-07-01")


@pytest.mark.parametrize(
    ("d", "expected"),
    [
        (date(2026, 7, 1), 1),
        (date(2026, 9, 30), 1),
        (date(2026, 10, 1), 2),
        (date(2026, 12, 31), 2),
        (date(2027, 1, 1), 3),
        (date(2027, 3, 31), 3),
        (date(2027, 4, 1), 4),
        (date(2027, 6, 30), 4),
        (datetime(2026, 6, 30, 23, 59, 59), 4),
    ],
)
def test_fiscal_quarter_edges(d, expected):
    assert fiscal_quarter(d) == expected


def test_fiscal_quarter_rejects_non_dates():
    with pytest.raises(TypeError):
        fiscal_quarter("2026-07-01")
