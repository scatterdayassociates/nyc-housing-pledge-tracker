"""Bottleneck measures, flags and the reform scorecard, on small made-up spans."""

import csv
from datetime import date, timedelta

import pandas as pd
import pytest
import yaml

from pipeline.model import flags as fl
from pipeline.model import forecast_run
from pipeline.sources.seeds import SEEDS_DIR

WINDOW = fl.Window.ending(date(2026, 6, 30), 12, 6)
SETTINGS = {
    "min_spans": 2,
    "median_grades": ["A", "B"],
    "flow_ratio_red_below": 0.9,
    "queue_growth_red_above": 0.15,
    "stalled_share_red_above": 0.25,
    "stalled_percentile": 0.8,
    "flag_when_red_at_least": 2,
    "reform_min_spans": 2,
    "stages": {"construction": {"order": 5, "benchmark": "bench"}},
}
BENCHMARKS = {
    "bench": {"value_low": 100.0, "value_high": 200.0, "unit": "days",
              "value_text": "100 to 200 days", "source_url": "https://example.org/bench"},
    "target": {"value_low": 90.0, "value_high": 90.0, "unit": "days", "value_text": "90 days",
               "source_url": "https://example.org/target"},
}  # fmt: skip
NO_MILESTONES = pd.DataFrame(
    {"project_id": [], "building_id": [], "milestone": [], "occurred_on": [], "is_estimated": []}
).astype({"project_id": object, "building_id": object, "milestone": object,
          "occurred_on": "datetime64[ns]", "is_estimated": bool})  # fmt: skip


def spans(*rows):
    base = {
        "stage": "construction", "building_id": None, "exited_on": None, "is_estimated": False,
        "channel": "city_financed", "path": "as_of_right", "is_candidate": False,
        "community_district": 310, "grade": "A", "homes": 10.0,
    }  # fmt: skip
    out = []
    for i, row in enumerate(rows):
        r = {"project_id": f"p{i}", **base, **row}
        r["entered_on"] = pd.Timestamp(r["entered_on"])
        r["exited_on"] = pd.Timestamp(r["exited_on"]) if r["exited_on"] else pd.NaT
        r["is_open"] = pd.isna(r["exited_on"])
        r["days"] = None if r["is_open"] else (r["exited_on"] - r["entered_on"]).days
        out.append(r)
    frame = pd.DataFrame(out)
    frame["days"] = pd.to_numeric(frame.days)
    return frame


def closed(n, days, *, entered=date(2025, 9, 1), **extra):
    return [{"entered_on": entered, "exited_on": entered + timedelta(days=days), **extra}] * n


def measure(rows, name, *, stage_settings=None, reforms=None, milestones=NO_MILESTONES):
    stage_settings = {"order": 5, "benchmark": "bench"} | (stage_settings or {})
    out = fl.stage_measures("construction", SETTINGS, stage_settings, rows, milestones,
                            BENCHMARKS, reforms or {}, WINDOW)  # fmt: skip
    return next(r for r in out if r["measure"] == name)


# ------------------------------------------------------------------------- helpers


def test_window_ends_on_the_data_s_last_day():
    assert WINDOW == fl.Window(date(2025, 7, 1), date(2026, 6, 30), date(2025, 12, 31))


def test_a_value_exactly_at_its_threshold_is_not_red():
    assert not fl.is_red_below(0.9, 0.9) and fl.is_red_below(0.89, 0.9)
    assert not fl.is_red_above(0.15, 0.15) and fl.is_red_above(0.16, 0.15)
    assert not fl.is_red_above(0.25, 0.25)
    assert not fl.is_red_above(None, 0.25) and not fl.is_red_below(None, 0.9)


def test_benchmarks_convert_to_days_at_their_high_end():
    assert fl.benchmark_days({"value_low": 5.0, "value_high": 7.0, "unit": "years"}) == 7 * 365.25
    assert fl.benchmark_days({"value_low": None, "value_high": 2.0, "unit": "years"}) == 730.5
    assert fl.benchmark_days({"value_low": 16.0, "value_high": None, "unit": "months"}) == 487.0
    assert fl.benchmark_days(None) is None


def test_in_stage_on_a_day():
    s = spans(
        {"entered_on": date(2026, 1, 1)},  # open
        {"entered_on": date(2026, 1, 1), "exited_on": date(2026, 6, 30)},  # left that day
        {"entered_on": date(2026, 1, 1), "exited_on": date(2026, 7, 1)},  # left after
        {"entered_on": date(2026, 7, 1)},  # not yet in
    )
    assert fl.in_stage_on(s, date(2026, 6, 30)).tolist() == [True, False, True, False]


def test_closed_durations_use_graded_projects_unless_every_project_counts():
    s = spans(*closed(1, 50), *closed(1, 60, grade="C"), *closed(1, 70, is_candidate=True),
              {"entered_on": date(2026, 1, 1)})  # fmt: skip
    assert fl.closed_durations(s, ["A", "B"]).days.tolist() == [50]
    assert fl.closed_durations(s, ["A", "B"], every_project=True).days.tolist() == [50, 60, 70]


def test_a_new_milestone_counts_for_the_same_building_or_the_whole_project():
    s = spans(
        {"project_id": "p", "building_id": "p-1", "entered_on": date(2025, 1, 1)},
        {"project_id": "q", "building_id": "q-1", "entered_on": date(2025, 1, 1)},
        {"project_id": "r", "building_id": "r-1", "entered_on": date(2025, 1, 1)},
        {"project_id": "t", "building_id": "t-1", "entered_on": date(2025, 1, 1)},
    )
    m = pd.DataFrame(
        [
            ("p", None, "permit_issued", date(2025, 6, 1), False),  # project-wide: counts
            ("q", "q-2", "permit_issued", date(2025, 6, 1), False),  # another building
            ("r", "r-1", "first_public_trace", date(2025, 6, 1), False),  # a copy, not news
            ("t", "t-1", "occupied", date(2025, 6, 1), True),  # estimated
            ("t", "t-1", "permit_issued", date(2024, 6, 1), False),  # before it entered
        ],
        columns=["project_id", "building_id", "milestone", "occurred_on", "is_estimated"],
    ).assign(occurred_on=lambda d: pd.to_datetime(d.occurred_on))
    assert fl.new_milestone_after_entry(s, m, date(2026, 6, 30)).tolist() == [
        True, False, False, False,
    ]  # fmt: skip


# ------------------------------------------------------------------------- measures


def test_median_against_the_benchmark_s_high_end():
    assert measure(spans(*closed(2, 200)), "median_days")["status"] == "clear"
    row = measure(spans(*closed(2, 201)), "median_days")
    assert (row["status"], row["value"], row["threshold"]) == ("red", 201, 200)
    assert row["compared_with"] == "published benchmark: 100 to 200 days"


def test_too_few_spans_means_not_measured_and_never_red():
    row = measure(spans(*closed(1, 900)), "median_days")
    assert (row["status"], row["value"]) == ("not_measured", None)
    # Spans that closed before the window do not count.
    old = closed(3, 900, entered=date(2023, 1, 1))
    assert measure(spans(*old), "median_days")["status"] == "not_measured"


def test_a_reform_target_replaces_the_benchmark_only_after_its_start_with_enough_spans():
    reform = {"start_date": date(2025, 10, 1), "applies_to": "all", "target_days_resolved": 90.0,
              "name": "Ninety days", "target_measure": "target",
              "source_url": "https://example.org/target"}  # fmt: skip
    settings = {"reform": "r"}
    # Two spans entered after the start, 150 days each: judged against 90 days.
    after = closed(2, 150, entered=date(2025, 10, 1))
    row = measure(spans(*after), "median_days", stage_settings=settings, reforms={"r": reform})
    assert (row["status"], row["threshold"]) == ("red", 90.0)
    assert row["compared_with"] == "reform target: Ninety days"
    # Only one span after the start: the benchmark still applies.
    mixed = closed(1, 150, entered=date(2025, 10, 1)) + closed(1, 150)
    row = measure(spans(*mixed), "median_days", stage_settings=settings, reforms={"r": reform})
    assert (row["status"], row["threshold"]) == ("clear", 200)
    # A reform that starts after the window: the benchmark applies.
    later = reform | {"start_date": date(2026, 7, 1)}
    row = measure(spans(*after), "median_days", stage_settings=settings, reforms={"r": later})
    assert row["threshold"] == 200


def test_flow_ratio_compares_homes_leaving_with_homes_entering():
    entering = [{"entered_on": date(2026, 1, 1), "homes": 50.0}] * 2
    leaving = [{"entered_on": date(2024, 1, 1), "exited_on": date(2026, 2, 1), "homes": 45.0}] * 2
    row = measure(spans(*entering, *leaving), "flow_ratio")
    assert (row["value"], row["status"]) == (0.9, "clear")  # exactly at the line
    fewer = [{**leaving[0], "homes": 44.0}] * 2
    assert measure(spans(*entering, *fewer), "flow_ratio")["status"] == "red"


def test_queue_trend_compares_homes_in_the_stage_with_six_months_earlier():
    then = [{"entered_on": date(2025, 6, 1), "exited_on": date(2026, 3, 1), "homes": 100.0}]
    now = [{"entered_on": date(2026, 3, 1), "homes": 57.5}] * 2  # 115 homes: 15 percent more
    row = measure(spans(*then, *now), "queue_trend")
    assert row["value"] == pytest.approx(0.15) and row["status"] == "clear"
    more = [{"entered_on": date(2026, 3, 1), "homes": 58.0}] * 2
    assert measure(spans(*then, *more), "queue_trend")["status"] == "red"


def test_flows_are_not_measured_where_entries_are_seen_only_at_the_end():
    row = measure(spans(*closed(4, 100)), "flow_ratio", stage_settings={"flow_population": "none"})
    assert row["status"] == "not_measured" and row["population"] == "none"


def test_stalled_means_past_the_80th_percentile_with_no_new_milestone():
    history = closed(5, 100, entered=date(2015, 1, 1))  # 80th percentile: 100 days
    waiting = [
        {"project_id": "old", "entered_on": date(2025, 1, 1)},  # 545 days, nothing new
        {"project_id": "moving", "entered_on": date(2025, 1, 1)},  # 545 days, a new permit
        {"project_id": "young-1", "entered_on": date(2026, 6, 1)},
        {"project_id": "young-2", "entered_on": date(2026, 6, 1)},
    ]
    m = pd.DataFrame(
        [("moving", None, "permit_issued", pd.Timestamp(2026, 1, 1), False)],
        columns=["project_id", "building_id", "milestone", "occurred_on", "is_estimated"],
    )
    row = measure(spans(*history, *waiting), "stalled_share", milestones=m)
    assert (row["value"], row["status"]) == (0.25, "clear")  # one of four, exactly at the line
    row = measure(spans(*history, *waiting), "stalled_share")  # no milestones: two of four
    assert (row["value"], row["status"]) == (0.5, "red")


def test_lease_up_is_not_measured_on_estimated_dates():
    rows = spans(*closed(40, 210, is_estimated=True), *[{"entered_on": date(2026, 1, 1),
                                                        "is_estimated": True}] * 40)  # fmt: skip
    settings = {"exclude_estimated": True, "min_spans": 30}
    out = fl.stage_measures("construction", SETTINGS, {"order": 6, "benchmark": "bench", **settings},
                            rows, NO_MILESTONES, BENCHMARKS, {}, WINDOW)  # fmt: skip
    assert {r["status"] for r in out} == {"not_measured"}


def test_share_of_the_real_clock_is_context_only():
    rows = spans(*closed(2, 100), *closed(2, 1000, stage="real_clock"))
    row = measure(rows, "real_clock_share")
    assert (row["value"], row["status"]) == (0.1, "context")


# --------------------------------------------------------------------------- flags


def measured(stage, *statuses):
    return [
        {"stage": stage, "stage_order": 1, "measure": m, "status": s}
        for m, s in zip(fl.MEASURES, statuses, strict=False)
    ]


def test_two_red_measures_flag_a_stage_and_one_does_not():
    frame = pd.DataFrame(
        measured("two", "red", "red", "clear", "clear", "context")
        + measured("one", "red", "clear", "clear", "clear", "context")
        + measured("thin", "red", "not_measured", "not_measured", "not_measured", "context")
    )
    out = fl.flags(frame, SETTINGS, WINDOW).set_index("stage")
    assert out.is_flagged.to_dict() == {"two": True, "one": False, "thin": False}
    assert out.loc["one", "red_count"] == 1 and out.loc["two", "measured_count"] == 4
    assert out.loc["thin", "note"] == "Too few measures to flag this stage."


# ----------------------------------------------------------------------- scorecard


def test_a_saving_is_taken_off_the_baseline():
    reforms = [
        {"reform_id": "saving", "baseline_measure": "bench", "target_days": None,
         "saving_days": 150.0, "target_measure": "target"},
        {"reform_id": "cap", "baseline_measure": "bench", "target_days": 90.0,
         "saving_days": None, "target_measure": "target"},
    ]  # fmt: skip
    out = fl.resolve_targets(reforms, BENCHMARKS)
    assert out["saving"]["target_days_resolved"] == 50.0  # 200 less 150
    assert out["cap"]["target_days_resolved"] == 90.0
    assert out["cap"]["baseline_text"] == "100 to 200 days"


def test_every_reform_status():
    base = {"name": "R", "stage": "construction", "applies_to": "all", "target_days_resolved": 120.0,
            "target_text": "", "baseline_days": 200.0, "baseline_text": "", "start_basis": "",
            "is_tracked": True, "source": "s", "source_url": "u"}  # fmt: skip
    reforms = {
        "untracked": base | {"is_tracked": False, "start_date": date(2025, 1, 1)},
        "no_date": base | {"start_date": None},
        "future": base | {"start_date": date(2027, 1, 1)},
        "early": base | {"start_date": date(2026, 5, 1)},
        "within": base | {"start_date": date(2025, 1, 1)},
        "above": base | {"start_date": date(2025, 1, 1), "target_days_resolved": 99.0},
    }
    rows = spans(*closed(2, 100, entered=date(2025, 9, 1)))
    out = fl.reform_scorecard({k: v | {"reform_id": k} for k, v in reforms.items()}, SETTINGS,
                              rows, set(), WINDOW, date(2026, 12, 10)).set_index("reform_id")  # fmt: skip
    assert out.status.to_dict() == {
        "untracked": "not_tracked", "no_date": "no_start_date", "future": "not_started",
        "early": "too_early", "within": "within_target", "above": "above_target",
    }  # fmt: skip
    assert out.loc["within", "since_start_median_days"] == 100
    assert out.loc["no_date", "recent_median_days"] == 100
    assert pd.isna(out.loc["untracked", "recent_median_days"])  # its route is not in our data


def test_a_district_reform_counts_only_its_districts():
    reform = {"reform_id": "ft", "name": "R", "stage": "construction",
              "applies_to": "fast_track_districts", "target_days_resolved": 90.0,
              "target_text": "", "baseline_days": 200.0, "baseline_text": "", "start_basis": "",
              "is_tracked": True, "source": "s", "source_url": "u", "start_date": None}  # fmt: skip
    rows = spans(*closed(1, 100, community_district=310), *closed(1, 300, community_district=101))
    out = fl.reform_scorecard({"ft": reform}, SETTINGS, rows, {310}, WINDOW, date(2026, 12, 10))
    assert out.recent_median_days.tolist() == [100] and out.recent_spans.tolist() == [1]


# --------------------------------------------------------------------------- config


def test_every_configured_benchmark_and_reform_exists():
    config = forecast_run.load_config()["flags"]
    with (SEEDS_DIR / "published_benchmarks.csv").open() as f:
        measures = {r["measure"] for r in csv.DictReader(f)}
    reforms = {
        r["reform_id"] for r in yaml.safe_load((SEEDS_DIR / "reforms.yaml").read_text())["reforms"]
    }
    for stage, settings in config["stages"].items():
        assert settings["benchmark"] in measures, stage
        assert settings.get("reform") is None or settings["reform"] in reforms, stage
        assert settings.get("flow_population", "all") in (
            "all",
            "rezoning",
            "city_financed",
            "none",
        )
    orders = [s["order"] for s in config["stages"].values()]
    assert orders == sorted(orders) == list(range(1, len(orders) + 1))
