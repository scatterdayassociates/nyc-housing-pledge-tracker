"""Compare our stage medians with the published figures in seeds/published_benchmarks.csv.

A large gap is a median outside the published range by more than a quarter of the nearest
bound. Every large gap needs a written explanation in docs/method-notes.md, under a heading
that names the measure's key.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from pathlib import Path

DAYS_PER = {"days": 1.0, "months": 365.25 / 12, "years": 365.25}
LARGE_GAP = 0.25
MIN_SPANS = 20  # fewer closed spans than this: too few to compare
MOSTLY_ESTIMATED = 0.5


@dataclass(frozen=True)
class Comparison:
    measure: str  # key in seeds/published_benchmarks.csv
    stage: str
    path: str  # "all", "rezoning" or "as_of_right"
    project_type: str  # "all", "city_financed" or "required_share"
    label: str


COMPARISONS: tuple[Comparison, ...] = (
    Comparison("official_clock_median", "official_clock", "all", "city_financed",
               "Official clock, started to finished, city-financed"),
    Comparison("real_clock_median", "real_clock", "all", "city_financed",
               "Real clock, first public record to finished, city-financed"),
    Comparison("conception_to_move_in", "real_clock_to_occupied", "all", "city_financed",
               "First public record to occupied, city-financed"),
    Comparison("precertification_and_environmental_review", "precertification", "rezoning",
               "all", "Pre-certification and environmental review, rezoning path"),
    Comparison("formal_land_use_review", "land_use_review", "rezoning", "all",
               "Formal land use review, rezoning path"),
    Comparison("predevelopment_and_financing", "predevelopment", "all", "city_financed",
               "Pre-development and financing, city-financed"),
    Comparison("permitting_before_construction", "permitting", "all", "all",
               "Permitting, new building filing to first permit"),
    Comparison("construction_after_permits", "construction", "all", "required_share",
               "Construction after permits, required-share"),
    Comparison("lease_up_median", "lease_up", "all", "all", "Lease-up, finished to occupied"),
)  # fmt: skip


@dataclass
class Result:
    comparison: Comparison
    unit: str
    published_low: float | None
    published_high: float | None
    published_text: str
    source: str
    ours_median: float | None  # in the published unit
    ours_p80: float | None
    closed_spans: int
    estimated_share: float
    verdict: str  # within range, close, large gap, too few to compare, not comparable
    explained: bool

    @property
    def needs_explanation(self) -> bool:
        return self.verdict == "large gap" and not self.explained


def _number(value) -> float | None:
    if value is None or value == "":
        return None
    number = float(value)
    return None if math.isnan(number) else number


def gap(median: float, low: float | None, high: float | None) -> float:
    """How far outside the published range, as a share of the nearest bound (0 when inside)."""
    lo = low if low is not None else 0.0
    hi = high if high is not None else math.inf
    if lo <= median <= hi:
        return 0.0
    bound = lo if median < lo else hi
    return abs(median - bound) / bound if bound else math.inf


def explained_measures(notes: str) -> set[str]:
    """Measure keys that have a section in the method notes: a heading that names the key in
    backticks, such as "### Real clock (`real_clock_median`)"."""
    keys = set()
    for heading in re.findall(r"^#{2,4}\s+(.+)$", notes, flags=re.M):
        keys.update(re.findall(r"`([a-z0-9_]+)`", heading))
    return keys


def compare(
    view_rows: list[dict], published: list[dict], notes: str
) -> list[Result]:  # fmt: skip
    by_key = {(r["stage"], r["path"], r["project_type"]): r for r in view_rows}
    measures = {p["measure"]: p for p in published}
    explained = explained_measures(notes)
    results = []
    for c in COMPARISONS:
        if c.measure not in measures:  # seeds not loaded: nothing to compare against
            continue
        p = measures[c.measure]
        unit = p["unit"]
        row = by_key.get((c.stage, c.path, c.project_type), {})
        closed = int(row.get("closed_spans") or 0)
        estimated = float(row.get("estimated_share") or 0.0)
        scale = DAYS_PER[unit]
        median = _number(row.get("median_days"))
        p80 = _number(row.get("p80_days"))
        median = median / scale if median is not None else None
        p80 = p80 / scale if p80 is not None else None
        low, high = _number(p["value_low"]), _number(p["value_high"])
        if closed < MIN_SPANS or median is None:
            verdict = "too few to compare"
        elif estimated > MOSTLY_ESTIMATED:
            verdict = "not comparable: mostly estimated"
        else:
            g = gap(median, low, high)
            verdict = "within range" if g == 0 else ("close" if g <= LARGE_GAP else "large gap")
        results.append(
            Result(
                c,
                unit,
                low,
                high,
                p["value_text"],
                p["source"],
                median,
                p80,
                closed,
                estimated,
                verdict,
                c.measure in explained,
            )  # fmt: skip
        )
    return results


def read_notes(path: Path) -> str:
    return path.read_text() if path.exists() else ""
