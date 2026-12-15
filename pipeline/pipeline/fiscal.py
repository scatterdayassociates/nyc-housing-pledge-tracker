"""The one fiscal-year helper for the pipeline. Nothing else computes fiscal years or quarters."""

from datetime import date, datetime


def fiscal_year(d: date | datetime) -> int:
    """Return the city fiscal year for a date.

    July 1 through June 30 belongs to the fiscal year named for the later calendar year:
    July 1, 2026 is in Fiscal Year 2027 and June 30, 2026 is in Fiscal Year 2026.
    A datetime is judged by its own calendar date, with no time zone conversion.
    """
    if isinstance(d, datetime):
        d = d.date()
    if not isinstance(d, date):
        raise TypeError(f"expected a date, got {type(d).__name__}")
    return d.year + 1 if d.month >= 7 else d.year


def fiscal_quarter(d: date | datetime) -> int:
    """Return the quarter (1 to 4) of the city fiscal year a date falls in.

    The first quarter runs July to September, the second October to December, the third January
    to March and the fourth April to June. Use it with fiscal_year for the year.
    """
    if isinstance(d, datetime):
        d = d.date()
    if not isinstance(d, date):
        raise TypeError(f"expected a date, got {type(d).__name__}")
    return (d.month + 5) % 12 // 3 + 1
