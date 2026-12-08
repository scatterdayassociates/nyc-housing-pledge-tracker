"""Benchmark comparison: unit conversion, the large-gap threshold and missing explanations."""

import math

import pytest

from pipeline.model import benchmarks as bm


def test_gap_is_zero_inside_the_range_and_a_share_of_the_nearest_bound_outside():
    assert bm.gap(6.0, 5.0, 7.0) == 0
    assert bm.gap(5.0, 5.0, 7.0) == 0 and bm.gap(7.0, 5.0, 7.0) == 0
    assert bm.gap(4.0, 5.0, 7.0) == pytest.approx(0.2)
    assert bm.gap(8.75, 5.0, 7.0) == pytest.approx(0.25)
    assert bm.gap(1.9, None, 2.0) == 0  # "under 2 years"
    assert bm.gap(2.5, None, 2.0) == pytest.approx(0.25)
    assert bm.gap(100, 30, None) == 0  # no upper bound
    assert math.isinf(bm.gap(1, 0.0, 0.0))


def published(measure, low, high, unit):
    return {"measure": measure, "value_low": low, "value_high": high, "unit": unit,
            "value_text": "text", "source": "a report"}  # fmt: skip


ALL = [
    published(c.measure, 1.0, 1.0, "days") for c in bm.COMPARISONS
]  # every measure must be present; each test overrides the ones it checks


def view(stage, path, project_type, median_days, closed=100, estimated=0.0):
    return {"stage": stage, "path": path, "project_type": project_type, "closed_spans": closed,
            "median_days": median_days, "p80_days": median_days * 1.5,
            "estimated_share": estimated}  # fmt: skip


def results(rows, overrides, notes=""):
    table = {p["measure"]: p for p in ALL}
    table.update({p["measure"]: p for p in overrides})
    return {r.comparison.measure: r for r in bm.compare(rows, list(table.values()), notes)}


def test_medians_convert_to_the_published_unit_and_get_a_verdict():
    rows = [
        view("official_clock", "all", "city_financed", 2.5 * 365.25),
        view("real_clock", "all", "city_financed", 4.8 * 365.25),
        view("formal_land_use_review", "rezoning", "all", 1),  # not a mapped stage key
        view("land_use_review", "rezoning", "all", 262.5),
        view("permitting", "all", "all", 600),
    ]
    out = results(rows, [
        published("official_clock_median", 2.4, 2.4, "years"),
        published("real_clock_median", 9.7, 9.7, "years"),
        published("formal_land_use_review", 210, 210, "days"),
        published("permitting_before_construction", 480, 480, "days"),
    ])  # fmt: skip
    assert out["official_clock_median"].ours_median == pytest.approx(2.5)
    assert out["official_clock_median"].verdict == "close"
    assert out["real_clock_median"].verdict == "large gap"
    assert out["formal_land_use_review"].verdict == "close"  # exactly a quarter above
    assert out["permitting_before_construction"].verdict == "close"
    assert out["permitting_before_construction"].ours_p80 == pytest.approx(900)


def test_months_convert_and_ranges_count_as_within():
    rows = [view("predevelopment", "all", "city_financed", 6 * 365.25)]
    out = results(rows, [published("predevelopment_and_financing", 5, 7, "years")])
    assert out["predevelopment_and_financing"].verdict == "within range"
    assert bm.DAYS_PER["months"] * 12 == pytest.approx(365.25)


def test_too_few_spans_or_mostly_estimated_are_not_compared():
    rows = [
        view("official_clock", "all", "city_financed", 900, closed=19),
        view("lease_up", "all", "all", 210, estimated=1.0),
    ]
    out = results(rows, [])
    assert out["official_clock_median"].verdict == "too few to compare"
    assert out["lease_up_median"].verdict == "not comparable: mostly estimated"
    assert out["real_clock_median"].verdict == "too few to compare"  # no row at all


def test_a_large_gap_needs_a_method_note_heading_naming_the_measure():
    rows = [view("real_clock", "all", "city_financed", 4.8 * 365.25)]
    override = [published("real_clock_median", 9.7, 9.7, "years")]
    assert results(rows, override)["real_clock_median"].needs_explanation
    notes = "# Method notes\n\n## Large gaps\n\n### Real clock (`real_clock_median`)\n\nWhy.\n"
    assert not results(rows, override, notes)["real_clock_median"].needs_explanation
    # A key mentioned in body text, not a heading, does not count.
    body_only = "# Method notes\n\nThe `real_clock_median` differs.\n"
    assert results(rows, override, body_only)["real_clock_median"].needs_explanation


def test_every_comparison_names_a_published_measure_in_the_seed_file():
    import csv

    from pipeline.settings import REPO_ROOT

    with open(REPO_ROOT / "seeds" / "published_benchmarks.csv", newline="") as f:
        measures = {row["measure"]: row for row in csv.DictReader(f)}
    for c in bm.COMPARISONS:
        assert c.measure in measures, c.measure
        assert measures[c.measure]["unit"] in bm.DAYS_PER, c.measure
