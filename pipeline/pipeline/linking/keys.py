"""Clean-up for the keys records are matched on: tax lots, building numbers, job numbers,
dates, addresses and names. Every function here is small and tested on its own."""

from __future__ import annotations

import re
from datetime import date, datetime

BOROUGH_CODES = {
    "1": 1, "MN": 1, "MANHATTAN": 1, "NEW YORK": 1,
    "2": 2, "BX": 2, "BRONX": 2, "THE BRONX": 2,
    "3": 3, "BK": 3, "BROOKLYN": 3, "KINGS": 3,
    "4": 4, "QN": 4, "QUEENS": 4,
    "5": 5, "SI": 5, "STATEN ISLAND": 5, "RICHMOND": 5,
}  # fmt: skip


def borough_code(value) -> int | None:
    """1 to 5 from a name, a two-letter code, a digit, or a district code such as BK16 or 310."""
    if value is None:
        return None
    text = str(value).strip().upper()
    if not text:
        return None
    if text in BOROUGH_CODES:
        return BOROUGH_CODES[text]
    match = re.match(r"^(MN|BX|BK|QN|SI)\s*\d+$", text)
    if match:
        return BOROUGH_CODES[match.group(1)]
    if re.fullmatch(r"[1-5]\d{2}", text):
        return int(text[0])
    return None


def bbl(borough, block, lot) -> str | None:
    """The 10-digit tax lot: borough digit, 5-digit block, 4-digit lot."""
    b = borough_code(borough)
    try:
        block_n = int(str(block).strip())
        lot_n = int(str(lot).strip())
    except (TypeError, ValueError):
        return None
    if b is None or not (0 < block_n < 100_000) or not (0 < lot_n < 10_000):
        return None
    return f"{b}{block_n:05d}{lot_n:04d}"


def clean_bbl(value) -> str | None:
    """A 10-digit tax lot, or None. Accepts numbers written as floats ('3054280092.0')."""
    if value is None:
        return None
    text = str(value).strip()
    if text.endswith(".0"):
        text = text[:-2]
    if not re.fullmatch(r"[1-5]\d{9}", text):
        return None
    if int(text[1:6]) == 0 or int(text[6:]) == 0:
        return None
    return text


def is_condo_billing_lot(value: str | None) -> bool:
    return bool(value) and 7501 <= int(value[6:]) <= 7599


def clean_bin(value) -> str | None:
    """A 7-digit Building Identification Number, or None for blanks and placeholders."""
    if value is None:
        return None
    text = str(value).strip()
    if text.endswith(".0"):
        text = text[:-2]
    if not re.fullmatch(r"[1-5]\d{6}", text) or is_placeholder_bin(text):
        return None
    return text


def is_placeholder_bin(value: str) -> bool:
    """Numbers such as 3000000 are given to lots with no assigned building."""
    return bool(re.fullmatch(r"[1-5]000000", value.strip()))


def job_number(value) -> str | None:
    """Job number without the newer system's document suffix: B00505340-S4 becomes B00505340."""
    if value is None:
        return None
    text = str(value).strip().upper()
    if not text:
        return None
    return text.split("-")[0]


_DATE_FORMATS = ("%m/%d/%Y", "%m/%d/%y %I:%M:%S %p", "%m/%d/%Y %I:%M:%S %p", "%Y%m%d")


def parse_date(value) -> date | None:
    """ISO timestamps, MM/DD/YYYY text, and MM/DD/YY with a time. Blanks and junk give None."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    if re.match(r"^\d{4}-\d{2}-\d{2}", text):
        try:
            return date.fromisoformat(text[:10])
        except ValueError:
            return None
    for fmt in _DATE_FORMATS:
        try:
            parsed = datetime.strptime(text, fmt).date()
        except ValueError:
            continue
        return parsed if 1900 < parsed.year < 2100 else None
    return None


_STREET_WORDS = {
    "AVENUE": "AVE", "AV": "AVE", "AVE": "AVE",
    "STREET": "ST", "STR": "ST", "ST": "ST",
    "ROAD": "RD", "RD": "RD",
    "PLACE": "PL", "PL": "PL",
    "BOULEVARD": "BLVD", "BLVD": "BLVD",
    "PARKWAY": "PKWY", "PKWY": "PKWY",
    "DRIVE": "DR", "DR": "DR",
    "LANE": "LN", "LN": "LN",
    "COURT": "CT", "CT": "CT",
    "TERRACE": "TER", "TER": "TER",
    "EAST": "E", "E": "E", "WEST": "W", "W": "W",
    "NORTH": "N", "N": "N", "SOUTH": "S", "S": "S",
    "SAINT": "ST",
}  # fmt: skip


def normalize_street(street) -> str | None:
    if street is None:
        return None
    text = re.sub(r"[^A-Z0-9 ]", " ", str(street).upper())
    words = []
    for word in text.split():
        word = re.sub(r"^(\d+)(ST|ND|RD|TH)$", r"\1", word)  # 110TH becomes 110
        words.append(_STREET_WORDS.get(word, word))
    return " ".join(words) or None


def normalize_house_number(number) -> str | None:
    if number is None:
        return None
    text = re.sub(r"\s+", "", str(number).upper())
    if not text or set(text) <= {"-"}:
        return None
    return text.lstrip("0") or None


def address_key(borough, house_number, street) -> str | None:
    """'3|280|MEEKER AVE': borough, house number and street, normalized for matching."""
    b = borough_code(borough)
    h = normalize_house_number(house_number)
    s = normalize_street(street)
    if b is None or h is None or s is None:
        return None
    return f"{b}|{h}|{s}"


# The housing agency or the Housing Development Corporation, as an applicant or lead agency.
HOUSING_AGENCY = re.compile(
    r"\bHPD\b|HOUSING PRESERVATION|\bHDC\b|HOUSING DEVELOPMENT CORPORATION", re.I
)


def block(bbl) -> str | None:
    """Borough and tax block: the first six digits of a ten-digit tax lot."""
    text = str(bbl or "")
    return text[:6] if len(text) == 10 and text.isdigit() else None


_NAME_NOISE = re.compile(
    r"\b(HDFC|H D F C|LLC|L L C|INC|LP|L P|CORP|CO|ASSOCIATES|HOUSING DEVELOPMENT FUND CORPORATION"
    r"|APARTMENTS|APTS|THE)\b"
)


def normalize_name(name) -> str:
    """Project names without legal suffixes, program codes such as .HPO.FY21, or punctuation."""
    if not name:
        return ""
    text = str(name).upper()
    text = re.sub(r"\.[A-Z0-9]+(\.FY\d+)?", " ", text)  # .HPO.FY21, .ELLA
    text = re.sub(r"\(.*?\)", " ", text)
    text = re.sub(r"[^A-Z0-9 ]", " ", text)
    text = _NAME_NOISE.sub(" ", text)
    return " ".join(text.split())


_HOMES = re.compile(r"(\d[\d,]*)\s*(?:\+/-\s*)?(?:D\.?\s?U\.?'?S?|DWELLING\s+UNITS?|UNITS)\b", re.I)


def proposed_homes(brief) -> int | None:
    """The largest 'N DUs' or 'N dwelling units' figure in a land use project brief."""
    if not brief:
        return None
    numbers = [int(m.replace(",", "")) for m in _HOMES.findall(str(brief))]
    numbers = [n for n in numbers if 0 < n < 20_000]
    return max(numbers) if numbers else None
