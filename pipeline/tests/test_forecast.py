"""The forecast's pure parts: dates, waiting-time curves, inputs as of a day, the simulation
and its summary."""

from dataclasses import replace
from datetime import date

import numpy as np
import pandas as pd
import pytest
from forecast_world import BACK, LIVE, SETTINGS, world

from pipeline.model import forecast as fc
from pipeline.model import forecast_run

# ------------------------------------------------------------------------------ dates


def test_months_before_keeps_month_ends():
    assert fc.months_before(date(2026, 6, 30), 6) == date(2025, 12, 31)
    assert fc.months_before(date(2026, 6, 30), 12) == date(2025, 6, 30)
    assert fc.months_before(date(2026, 8, 31), 6) == date(2026, 2, 28)
    assert fc.months_before(date(2024, 3, 30), 1) == date(2024, 2, 29)
    assert fc.months_before(date(2026, 3, 15), 1) == date(2026, 2, 15)


def test_calendar_months_start_the_day_after_the_as_of_day():
    assert fc.calendar_months(date(2026, 6, 30), date(2026, 8, 31)) == [(1, 31), (32, 31)]
    assert fc.calendar_months(date(2026, 6, 15), date(2026, 7, 10)) == [(1, 15), (16, 10)]


def test_fiscal_years_come_from_the_lookup():
    years = fc.fiscal_year_by_day(date(2026, 6, 29), date(2026, 7, 1))
    assert years.tolist() == [2026, 2026, 2027]


def test_last_complete_fiscal_year():
    assert fc.last_complete_fiscal_year(date(2024, 6, 30)) == 2024
    assert fc.last_complete_fiscal_year(date(2024, 7, 1)) == 2024
    assert fc.last_complete_fiscal_year(date(2025, 6, 29)) == 2024


# --------------------------------------------------------------------------- survival


def test_survival_curve_from_ended_and_waiting_projects():
    everyone_ended = fc.Survival.fit([10, 20, 30], [])
    assert everyone_ended.surv.tolist() == pytest.approx([2 / 3, 1 / 3, 0])
    assert everyone_ended.median_days == 20
    assert everyone_ended.never_share == 0
    # A project still waiting at 20 days leaves the group at risk after 20 days.
    censored = fc.Survival.fit([10, 30], [20])
    assert censored.surv.tolist() == pytest.approx([2 / 3, 0])
    assert censored.survival_at(25) == pytest.approx(2 / 3)
    # Two projects still waiting past the longest wait that ended: half never ended.
    never = fc.Survival.fit([10, 20], [100, 100])
    assert never.surv.tolist() == pytest.approx([3 / 4, 1 / 2])
    assert never.never_share == pytest.approx(0.5)
    assert never.median_days == 20


def test_remaining_time_comes_only_from_longer_waits():
    curve = fc.Survival.fit([10, 20, 30], [])
    draws = curve.draw(np.random.default_rng(1), 15, 2000)
    assert set(draws) == {5.0, 15.0}  # 20 - 15 and 30 - 15; never 10
    # Waiting exactly 20 days and still waiting: only the 30-day project is left.
    assert set(curve.draw(np.random.default_rng(1), 20, 100)) == {10.0}


def test_a_project_waiting_longer_than_any_that_ended_does_not_end():
    curve = fc.Survival.fit([10, 20, 30], [])
    assert np.isnan(curve.draw(np.random.default_rng(1), 31, 100)).all()


def test_the_never_ended_share_drops_out_in_proportion():
    # After 15 days, a quarter of the starting group has ended; of the rest (three quarters),
    # one in three ends at 20 days and two in three never end in the record.
    curve = fc.Survival.fit([10, 20], [100, 100])
    draws = curve.draw(np.random.default_rng(2), 15, 30_000)
    ended = ~np.isnan(draws)
    assert set(draws[ended]) == {5.0}
    assert ended.mean() == pytest.approx(1 / 3, abs=0.02)


# ------------------------------------------------------------------- building blocks


def test_swing_factors_are_centered_and_keep_their_spread():
    yearly = pd.Series({2014: 100, 2015: 100, 2016: 200, 2017: 150, 2018: 175, 2019: 999})
    factors = fc.swing_factors(yearly, since=2016, through=2018)
    # 2016: 200 against 100; 2017: 150 against 150; 2018: 175 against 175. 2019 is excluded.
    assert factors.size == 3
    assert np.exp(np.log(factors).mean()) == pytest.approx(1)
    assert factors[0] / factors[1] == pytest.approx(2)
    assert fc.swing_factors(yearly, since=2016, through=2017).tolist() == [1.0]


def test_monthly_rate_counts_only_the_window():
    dates = pd.Series(pd.to_datetime(["2022-06-30", "2022-07-01", "2024-06-30", "2024-07-01"]))
    assert fc.monthly_rate(dates, date(2022, 6, 30), date(2024, 6, 30), 24) == 2 / 24


# ------------------------------------------------------------------------------ inputs


def test_the_backtest_hides_everything_after_its_day():
    projects, spans = world()
    inp = fc.prepare(projects, spans, BACK, SETTINGS)
    pipe = inp.pipeline.set_index("project_id")
    assert set(pipe.index) == {"cand-1", "later-1", "zone-1", "zone-2"}  # soon-1 not seen yet
    assert pipe.loc["cand-1", "homes"] == 80
    # later-1's home count was not known before it started.
    assert np.isnan(pipe.loc["later-1", "homes"])
    # zone-1's land use review ended in December 2024: still open on June 30, 2024.
    assert pipe.loc["zone-1", ["group", "stage"]].tolist() == ["rezoning", "land_use_review"]
    assert pipe.loc["zone-1", "entered_on"] == pd.Timestamp(2023, 6, 1)
    assert pipe.loc["zone-1", "elapsed"] == (BACK - date(2023, 6, 1)).days
    # zone-2 was certified in March 2024: it waits in land use review from then.
    assert pipe.loc["zone-2", "stage"] == "land_use_review"
    assert pipe.loc["zone-2", "entered_on"] == pd.Timestamp(2024, 3, 1)
    assert pipe.loc["cand-1", ["group", "stage"]].tolist() == ["visible", fc.VISIBLE_STAGE]
    # Waiting times: zone-1's review is still waiting on that day.
    lur = inp.survival["land_use_review"]
    assert (lur.events, lur.censored) == (6, 1)
    seen = inp.survival[fc.VISIBLE_STAGE]
    assert (seen.events, seen.censored) == (6, 2)
    assert inp.rates == {
        "rezoning": 2 / 24, "visible": 2 / 24, "at_start": 6 / 24, "required_share": 6 / 24,
    }  # fmt: skip
    assert inp.notes == [
        "3 of 4 pipeline projects have no home estimate; "
        "their sizes are drawn from past projects on the same path."
    ]


def test_the_live_run_sees_later_starts_and_stage_ends():
    projects, spans = world()
    inp = fc.prepare(projects, spans, LIVE, SETTINGS)
    pipe = inp.pipeline.set_index("project_id")
    assert set(pipe.index) == {"cand-1", "zone-1", "zone-2", "soon-1"}
    assert pipe.loc["zone-1", "stage"] == "predevelopment"
    assert pipe.loc["zone-1", "entered_on"] == pd.Timestamp(2024, 12, 1)
    assert inp.survival[fc.VISIBLE_STAGE].events == 7  # later-1 started
    assert inp.rates["visible"] == 1 / 24 and inp.rates["at_start"] == 0
    assert inp.rates["required_share"] == 7 / 24


def test_sizes_come_from_each_group_s_past_projects():
    projects, spans = world()
    inp = fc.prepare(projects, spans, BACK, SETTINGS)
    assert sorted(inp.sizes["rezoning"]) == [150, 160, 170, 180, 190, 200]
    assert sorted(inp.sizes["at_start"]) == [60] * 6
    assert set(inp.sizes["required_share"]) == {10}


# -------------------------------------------------------------------------- simulation


def inputs(rows, *, survival=None, rates=None, sizes=None, swings=None):
    flat = fc.Survival.fit([100] * 5, [])
    columns = ["project_id", "group", "stage", "entered_on", "elapsed", "homes"]
    return fc.Inputs(
        as_of=LIVE,
        survival={stage: flat for stage in fc.STAGES} | (survival or {}),
        pipeline=pd.DataFrame(rows, columns=columns).astype({"elapsed": float, "homes": float}),
        rates={"rezoning": 0.0, "visible": 0.0, "at_start": 0.0, "required_share": 0.0}
        | (rates or {}),
        sizes={g: np.array([1.0]) for g in (*fc.CITY_GROUPS, "required_share")} | (sizes or {}),
        swings={"city_financed": np.ones(1), "required_share": np.ones(1)} | (swings or {}),
    )


def pipeline_row(stage=fc.VISIBLE_STAGE, elapsed=0, homes=10, group="visible"):
    return ("p", group, stage, None, elapsed, homes)


def by_year(sim, matrix):
    return dict(zip(sim.fiscal_years.tolist(), np.median(matrix, axis=0).tolist(), strict=True))


def test_a_start_lands_in_the_fiscal_year_of_its_day():
    # 365 days after June 30, 2026 is June 30, 2027 (Fiscal Year 2027); 366 is July 1, 2027.
    for days, year in ((365, 2027), (366, 2028)):
        sim = fc.simulate(
            inputs([pipeline_row()], survival={fc.VISIBLE_STAGE: fc.Survival.fit([days] * 5, [])}),
            SETTINGS,
        )
        assert by_year(sim, sim.city_pipeline)[year] == 10
        assert sim.city_pipeline.sum() == 10 * SETTINGS.runs


def test_a_rezoning_project_passes_through_every_later_stage():
    two_hundred = fc.Survival.fit([200] * 5, [])
    sim = fc.simulate(
        inputs([pipeline_row("precertification", group="rezoning")],
               survival=dict.fromkeys(fc.REZONING_CHAIN, two_hundred)),
        SETTINGS,
    )  # fmt: skip
    # 600 days after June 30, 2026 is February 20, 2028: Fiscal Year 2028.
    assert by_year(sim, sim.city_pipeline) == {2027: 0, 2028: 10, 2029: 0}


def test_a_stalled_project_does_not_start():
    sim = fc.simulate(inputs([pipeline_row(elapsed=500)]), SETTINGS)
    assert sim.city_pipeline.sum() == 0


def test_unknown_home_counts_are_drawn_from_the_group_s_sizes():
    sim = fc.simulate(
        inputs([pipeline_row(homes=np.nan)], sizes={"visible": np.array([7.0])}), SETTINGS
    )
    assert np.unique(sim.city_pipeline.sum(axis=1)).tolist() == [7.0]


def test_arrivals_come_at_the_monthly_pace():
    sim = fc.simulate(inputs([], rates={"at_start": 10.0, "required_share": 5.0}), SETTINGS)
    first_year = np.median(sim.city_arrivals[:, 0])
    assert 105 <= first_year <= 135  # 120 expected
    assert 50 <= np.median(sim.required_share[:, 0]) <= 70  # 60 expected


def test_the_year_swing_scales_a_whole_year_s_starts():
    sim = fc.simulate(
        inputs([pipeline_row(homes=10)], survival={fc.VISIBLE_STAGE: fc.Survival.fit([30] * 5, [])},
               swings={"city_financed": np.array([2.0])}),
        SETTINGS,
    )  # fmt: skip
    assert by_year(sim, sim.city_pipeline)[2027] == 20


def test_the_same_seed_gives_the_same_numbers():
    projects, spans = world()
    inp = fc.prepare(projects, spans, BACK, SETTINGS)
    first, again = fc.simulate(inp, SETTINGS), fc.simulate(inp, SETTINGS)
    assert np.array_equal(first.total, again.total)
    other = fc.simulate(inp, replace(SETTINGS, seed=8))
    assert not np.array_equal(first.total, other.total)


def test_percentiles_are_taken_run_by_run():
    sim = fc.Simulation(
        as_of=LIVE,
        fiscal_years=np.array([2027, 2028]),
        city_pipeline=np.array([[0.0, 10], [10, 0], [10, 10]]),
        city_arrivals=np.zeros((3, 2)),
        required_share=np.array([[20.0, 0], [10, 0], [0, 0]]),
    )
    rows = fc.summarize(sim).set_index(["channel", "fiscal_year"])
    city = rows.loc[("city_financed", 2028)]
    # Medians of 10 a year, but the median run has 10 homes over both years, not 20.
    assert (city.p50, city.cumulative_p50) == (10, 10)
    # All homes are summed run by run: 20, 20 and 10 in Fiscal Year 2027.
    every = rows.loc[("all", 2027)]
    assert every.p50 == 20
    assert pd.isna(rows.loc[("required_share", 2027), "pipeline_p50"])


def test_the_config_file_loads():
    settings = fc.Settings.from_config(forecast_run.load_config())
    assert settings.runs == 2000 and settings.last_fiscal_year == 2036
    assert settings.city_rules == ("city_financed_new",)
