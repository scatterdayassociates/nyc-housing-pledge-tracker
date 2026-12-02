from datetime import date, datetime

import pytest

from pipeline.fiscal import fiscal_year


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
