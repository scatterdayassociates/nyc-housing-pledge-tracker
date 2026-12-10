"""Forecast of homes started per fiscal year (build plan section 8; DECISIONS.md, milestone 5).

numpy only, seeded, so a rerun gives the same numbers. The simulation runs `runs` times from
an as-of day T, the production data's last day, and records the fiscal year each home starts.

City-financed new construction homes come from two places:

1. The visible pipeline: projects seen by T that had not started by T. A project is seen from
   its first land use application or environmental review tied to the housing agency, the
   records that make a city-financed candidate (`core.projects.visible_on`). Its remaining time in its current stage is drawn from every
   project that had already waited as long: the ones that went on to start, and the ones
   still waiting (a survival curve). So a long wait lowers the chance of ever starting, and a
   project waiting longer than any project that started is unlikely to start. Later stages
   are drawn the same way from a wait of zero, until it starts.
2. Arrivals not yet seen, at the pace of the 24 months before T, in three groups: rezoning
   projects (arriving at pre-certification), projects seen in pre-development, and projects
   with no earlier record, which arrive at their start.

Each simulated fiscal year's starts are then scaled by a swing drawn from past year-to-year
changes in starts, so the band is as wide as real years have been.

Required-share homes arrive at their start only, at the same 24-month pace, with their own
swing (DECISIONS.md: no pipeline model for them at launch).

The back-test is the same procedure from an earlier T.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta

import numpy as np
import pandas as pd

from pipeline.fiscal import fiscal_year

REZONING_CHAIN = ("precertification", "land_use_review", "predevelopment")
VISIBLE_STAGE = "visible_to_start"  # pre-development counted from the first visible record
STAGES = (*REZONING_CHAIN, VISIBLE_STAGE)
CITY_GROUPS = ("rezoning", "visible", "at_start")
CHANNELS = ("city_financed", "required_share", "all")
MIN_EVENTS = 5
MIN_WINDOW_SIZES = 30


@dataclass(frozen=True)
class Settings:
    runs: int
    seed: int
    last_fiscal_year: int
    arrival_window_months: int
    cohort_since: date
    sizes_started_since: date
    swing_since_fiscal_year: int
    city_rules: tuple[str, ...]
    required_rules: tuple[str, ...]

    @classmethod
    def from_config(cls, config: dict) -> Settings:
        f = config["forecast"]
        return cls(
            runs=int(f["runs"]),
            seed=int(f["seed"]),
            last_fiscal_year=int(f["last_fiscal_year"]),
            arrival_window_months=int(f["arrival_window_months"]),
            cohort_since=as_date(f["cohort_since"]),
            sizes_started_since=as_date(f["sizes_started_since"]),
            swing_since_fiscal_year=int(f["swing_since_fiscal_year"]),
            city_rules=tuple(f["channels"]["city_financed"]["rules"]),
            required_rules=tuple(f["channels"]["required_share"]["rules"]),
        )


def as_date(value) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


# ------------------------------------------------------------------------------ dates


def months_before(d: date, months: int) -> date:
    """The same day `months` calendar months earlier. The last day of a month maps to the last
    day of the earlier month (6 months before June 30 is December 31); a day the earlier month
    lacks becomes its last day."""
    month_index = d.year * 12 + (d.month - 1) - months
    year, month = divmod(month_index, 12)
    following = date(year + (month == 11), (month + 1) % 12 + 1, 1)
    last = (following - timedelta(days=1)).day
    is_month_end = (d + timedelta(days=1)).month != d.month
    return date(year, month + 1, last if is_month_end else min(d.day, last))


def calendar_months(as_of: date, end: date) -> list[tuple[int, int]]:
    """(first day's offset from as_of, length in days) for each calendar month from the day
    after as_of through end."""
    out = []
    start = as_of + timedelta(days=1)
    while start <= end:
        following = date(start.year + (start.month == 12), start.month % 12 + 1, 1)
        stop = min(following - timedelta(days=1), end)
        out.append(((start - as_of).days, (stop - start).days + 1))
        start = following
    return out


def fiscal_year_by_day(as_of: date, end: date) -> np.ndarray:
    """Fiscal year of each day from as_of (offset 0) through end, from the one tested helper."""
    return np.array([fiscal_year(as_of + timedelta(days=i)) for i in range((end - as_of).days + 1)])


def last_complete_fiscal_year(as_of: date) -> int:
    fy = fiscal_year(as_of)
    return fy if fiscal_year(as_of + timedelta(days=1)) != fy else fy - 1


# --------------------------------------------------------------------------- survival


@dataclass(frozen=True)
class Survival:
    """Time to the end of a stage, from projects that ended it (events) and projects still in
    it (censored at their wait so far): a Kaplan-Meier curve. `surv[k]` is the share not yet
    ended just after `times[k]`. When the curve stays above zero after the last event, that
    share never ended in the record we have."""

    times: np.ndarray
    surv: np.ndarray
    events: int
    censored: int

    @classmethod
    def fit(cls, events, censored) -> Survival:
        events = np.sort(np.asarray(events, dtype=float))
        censored = np.asarray(censored, dtype=float)
        times = np.unique(events)
        everyone = np.sort(np.concatenate([events, censored]))
        at_risk = everyone.size - np.searchsorted(everyone, times, side="left")
        ended = np.searchsorted(events, times, side="right") - np.searchsorted(
            events, times, side="left"
        )
        surv = np.cumprod(1.0 - ended / at_risk) if times.size else np.ones(0)
        return cls(times, surv, int(events.size), int(censored.size))

    def survival_at(self, t: float) -> float:
        """Share still in the stage after waiting t days."""
        i = int(np.searchsorted(self.times, t, side="right"))
        return 1.0 if i == 0 else float(self.surv[i - 1])

    @property
    def never_share(self) -> float:
        """Share that had not ended the stage after the longest wait that did end it."""
        return float(self.surv[-1]) if self.surv.size else 1.0

    @property
    def median_days(self) -> float | None:
        below = np.nonzero(self.surv <= 0.5)[0]
        return float(self.times[below[0]]) if below.size else None

    def draw(self, rng: np.random.Generator, elapsed: float, n: int) -> np.ndarray:
        """Remaining days for a project that has waited `elapsed` days, one value per draw;
        NaN when, like the share of such projects still waiting, it does not end the stage."""
        s_now = self.survival_at(elapsed)
        first = int(np.searchsorted(self.times, elapsed, side="right"))
        later = self.times[first:]
        out = np.full(n, np.nan)
        if s_now <= 0 or later.size == 0:
            return out
        before = np.concatenate([[s_now], self.surv[first:-1]])
        chance = np.cumsum((before - self.surv[first:]) / s_now)
        k = np.searchsorted(chance, rng.random(n), side="left")
        ok = k < later.size
        out[ok] = later[k[ok]] - elapsed
        return out


# ------------------------------------------------------------------- building blocks


def swing_factors(yearly_homes: pd.Series, since: int, through: int) -> np.ndarray:
    """Each fiscal year's starts against the mean of the two years before, from `since`
    through `through`, as factors centered on 1 (the geometric mean is divided out), so the
    band widens by past swings without carrying a past trend forward. [1.0] when fewer than
    three years are available."""
    ratios = []
    for year in range(since, through + 1):
        now, before = (
            yearly_homes.get(year),
            [yearly_homes.get(year - 1), yearly_homes.get(year - 2)],
        )
        if now is None or any(b is None for b in before) or not now or not sum(before):
            continue
        ratios.append(now / (sum(before) / 2))
    if len(ratios) < 3:
        return np.ones(1)
    logs = np.log(np.asarray(ratios, dtype=float))
    return np.exp(logs - logs.mean())


def monthly_rate(dates: pd.Series, window_start: date, window_end: date, months: int) -> float:
    """Events per month dated after window_start and on or before window_end."""
    d = pd.to_datetime(pd.Series(dates))
    inside = (d > pd.Timestamp(window_start)) & (d <= pd.Timestamp(window_end))
    return float(inside.sum()) / months


def percentile_rows(matrix: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """10th, 50th and 90th percentiles across runs (rows), for each column."""
    p10, p50, p90 = np.percentile(matrix, [10, 50, 90], axis=0)
    return p10, p50, p90


# ------------------------------------------------------------------------------ inputs


@dataclass
class Inputs:
    as_of: date
    survival: dict[str, Survival]
    pipeline: pd.DataFrame  # project_id, group, stage, elapsed, homes (NaN when unknown)
    rates: dict[str, float]  # per month: the three city groups and required_share
    sizes: dict[str, np.ndarray]
    swings: dict[str, np.ndarray]  # city_financed, required_share
    notes: list[str] = field(default_factory=list)


def _days(later: pd.Series, earlier: pd.Series) -> np.ndarray:
    return (later - earlier).dt.days.to_numpy(dtype=float)


def prepare(projects: pd.DataFrame, spans: pd.DataFrame, as_of: date, settings: Settings) -> Inputs:
    """Everything the simulation needs, as it could be known on `as_of`: starts, stage ends
    and visible records after that day are treated as unknown, and so are the home counts of
    housing agency projects that had not started by then.

    projects: project_id, channel, rule_id, path, is_candidate, is_new_construction,
        start_date, counted_homes, visible_on.
    spans: project-level stage spans (project_id, stage, entered_on, exited_on).
    """
    t = pd.Timestamp(as_of)
    window_start = months_before(as_of, settings.arrival_window_months)
    cohort = pd.Timestamp(settings.cohort_since)
    p = projects.copy()
    p["start_date"] = pd.to_datetime(p.start_date)
    p["visible_on"] = pd.to_datetime(p.visible_on)
    p["counted_homes"] = pd.to_numeric(p.counted_homes, errors="coerce")
    p["is_candidate"] = p.is_candidate.astype(bool)
    p["is_new_construction"] = p.is_new_construction.astype(bool)

    city = p[p.rule_id.isin(settings.city_rules) & p.is_new_construction]
    started = city[~city.is_candidate & (city.start_date <= t)]
    required = p[p.rule_id.isin(settings.required_rules) & ~p.is_candidate]
    required_started = required[required.start_date <= t]

    # Rezoning-path spans entered by as_of; an end after as_of is unknown on that day.
    s = spans[spans.stage.isin(REZONING_CHAIN)][["project_id", "stage", "entered_on", "exited_on"]]
    s = s.assign(entered_on=pd.to_datetime(s.entered_on), exited_on=pd.to_datetime(s.exited_on))
    s = s.merge(p[["project_id", "path"]], on="project_id")
    s = s[(s.path == "rezoning") & s.project_id.isin(set(city.project_id)) & (s.entered_on <= t)]
    s = s.assign(closed=s.exited_on <= t)
    s = s.assign(
        exit_known=s.exited_on.where(s.closed),
        days=_days(s.exited_on, s.entered_on),
        waited=_days(pd.Series(t, index=s.index), s.entered_on),
    )

    # The visible pipeline on as_of: seen by then, not started by then.
    visible = city.visible_on <= t  # an unknown date compares False
    pipe = city[visible & (city.start_date.isna() | (city.start_date > t))]
    rezoning_ids = set(s.project_id)
    rows = []
    for project in pipe.itertuples():
        homes = project.counted_homes if project.is_candidate else np.nan
        homes = float(homes) if pd.notna(homes) and homes > 0 else np.nan
        current = None
        if project.project_id in rezoning_ids:
            own = s[s.project_id == project.project_id].set_index("stage")
            last = [st for st in REZONING_CHAIN if st in own.index][-1]
            span = own.loc[last]
            if not span.closed:
                current = (last, span.entered_on)
            elif last != REZONING_CHAIN[-1]:
                current = (REZONING_CHAIN[REZONING_CHAIN.index(last) + 1], span.exit_known)
        if current is not None:
            group, (stage, entered) = "rezoning", current
        else:
            group, stage, entered = "visible", VISIBLE_STAGE, project.visible_on
        rows.append(
            {
                "project_id": project.project_id,
                "group": group,
                "stage": stage,
                "entered_on": entered,
                "elapsed": float((t - entered).days),
                "homes": homes,
            }
        )
    columns = ["project_id", "group", "stage", "entered_on", "elapsed", "homes"]
    pipeline = pd.DataFrame(rows, columns=columns).astype({"elapsed": float, "homes": float})

    # Survival curves, from projects that entered each stage since cohort_since: ended by
    # as_of (events) or still waiting on as_of (censored).
    survival = {}
    for stage in REZONING_CHAIN:
        st = s[(s.stage == stage) & (s.entered_on >= cohort)]
        survival[stage] = Survival.fit(st[st.closed].days, st[~st.closed].waited)
    seen_before_start = started.visible_on < started.start_date
    ended = started[seen_before_start & (started.path != "rezoning")]
    ended = ended[ended.visible_on >= cohort]
    waiting = pipeline[(pipeline.stage == VISIBLE_STAGE) & (pipeline.entered_on >= cohort)]
    survival[VISIBLE_STAGE] = Survival.fit(
        _days(ended.start_date, ended.visible_on), waiting.elapsed
    )
    for stage, curve in survival.items():
        if curve.events < MIN_EVENTS:
            raise ValueError(f"Only {curve.events} projects ended {stage} by {as_of}.")

    # Arrivals in the window before as_of, by group.
    months = settings.arrival_window_months
    arrivals = city[visible & (city.visible_on > pd.Timestamp(window_start))]
    is_rezoning = arrivals.project_id.isin(rezoning_ids)
    unseen = started[~seen_before_start]
    w = (window_start, as_of, months)
    rates = {
        "rezoning": monthly_rate(arrivals[is_rezoning].visible_on, *w),
        "visible": monthly_rate(arrivals[~is_rezoning].visible_on, *w),
        "at_start": monthly_rate(unseen.start_date, *w),
        "required_share": monthly_rate(required_started.start_date, *w),
    }

    # Home counts to draw from: the arrival window when it holds enough projects, otherwise
    # every project started since sizes_started_since.
    def pool(frame: pd.DataFrame) -> np.ndarray:
        frame = frame[frame.counted_homes > 0]
        chosen = frame[frame.start_date > pd.Timestamp(window_start)]
        if len(chosen) < MIN_WINDOW_SIZES:
            chosen = frame[frame.start_date >= pd.Timestamp(settings.sizes_started_since)]
        return chosen.counted_homes.to_numpy(dtype=float)

    seen_any = started[seen_before_start]
    sizes = {
        "rezoning": pool(seen_any[seen_any.path == "rezoning"]),
        "visible": pool(seen_any[seen_any.path != "rezoning"]),
        "at_start": pool(unseen),
        "required_share": pool(required_started),
    }
    for key, values in sizes.items():
        if values.size == 0:
            raise ValueError(f"No home counts to draw from for {key} by {as_of}.")

    through = last_complete_fiscal_year(as_of)
    swings = {}
    for channel, frame in (("city_financed", started), ("required_share", required_started)):
        yearly = frame.groupby(frame.start_date.map(fiscal_year)).counted_homes.sum()
        swings[channel] = swing_factors(yearly, settings.swing_since_fiscal_year, through)

    notes = []
    unknown = int(pipeline.homes.isna().sum())
    if unknown:
        notes.append(
            f"{unknown} of {len(pipeline)} pipeline projects have no home estimate; "
            "their sizes are drawn from past projects on the same path."
        )
    return Inputs(as_of, survival, pipeline, rates, sizes, swings, notes)


# -------------------------------------------------------------------------- simulation


@dataclass
class Simulation:
    as_of: date
    fiscal_years: np.ndarray
    city_pipeline: np.ndarray  # runs x fiscal years
    city_arrivals: np.ndarray
    required_share: np.ndarray

    @property
    def city(self) -> np.ndarray:
        return self.city_pipeline + self.city_arrivals

    @property
    def total(self) -> np.ndarray:
        return self.city + self.required_share


def simulate(inputs: Inputs, settings: Settings) -> Simulation:
    rng = np.random.default_rng(settings.seed)
    runs = settings.runs
    end = date(settings.last_fiscal_year, 6, 30)
    horizon = (end - inputs.as_of).days
    by_day = fiscal_year_by_day(inputs.as_of, end)
    years = np.unique(by_day[1:])
    year_index = np.searchsorted(years, by_day)
    shape = (runs, years.size)
    city_pipeline, city_arrivals, required = np.zeros(shape), np.zeros(shape), np.zeros(shape)

    def add(matrix, run, day, homes):
        day = np.maximum(np.round(day), 1)
        ok = ~np.isnan(day) & ~np.isnan(homes) & (day <= horizon)
        np.add.at(matrix, (run[ok], year_index[day[ok].astype(int)]), homes[ok])

    def later_stages(stage: str, n: int) -> np.ndarray:
        total = np.zeros(n)
        if stage in REZONING_CHAIN:
            for after in REZONING_CHAIN[REZONING_CHAIN.index(stage) + 1 :]:
                total += inputs.survival[after].draw(rng, 0.0, n)
        return total

    every_run = np.arange(runs)
    for project in inputs.pipeline.itertuples():
        days = inputs.survival[project.stage].draw(rng, project.elapsed, runs)
        days = days + later_stages(project.stage, runs)
        homes = (
            np.full(runs, project.homes)
            if not np.isnan(project.homes)
            else rng.choice(inputs.sizes[project.group], runs)
        )
        add(city_pipeline, every_run, days, homes)

    months = calendar_months(inputs.as_of, end)
    first_day = np.array([m[0] for m in months])
    length = np.array([m[1] for m in months])

    def arrivals(rate: float):
        counts = rng.poisson(rate, (runs, len(months)))
        run = np.repeat(np.repeat(every_run, len(months)), counts.ravel())
        month = np.repeat(np.tile(np.arange(len(months)), runs), counts.ravel())
        return run, first_day[month] + np.floor(rng.random(run.size) * length[month])

    for group in CITY_GROUPS:
        run, day = arrivals(inputs.rates[group])
        if group == "rezoning":
            day = day + inputs.survival[REZONING_CHAIN[0]].draw(rng, 0.0, run.size)
            day = day + later_stages(REZONING_CHAIN[0], run.size)
        elif group == "visible":
            day = day + inputs.survival[VISIBLE_STAGE].draw(rng, 0.0, run.size)
        add(city_arrivals, run, day, rng.choice(inputs.sizes[group], run.size))
    run, day = arrivals(inputs.rates["required_share"])
    add(required, run, day, rng.choice(inputs.sizes["required_share"], run.size))

    # Each fiscal year's starts move up or down together, as much as past years' starts moved
    # against the two years before them: one factor per run, year and channel, applied to the
    # year's starts, the same total the factors were measured on.
    swing = {channel: rng.choice(factors, shape) for channel, factors in inputs.swings.items()}
    city_pipeline *= swing["city_financed"]
    city_arrivals *= swing["city_financed"]
    required *= swing["required_share"]
    return Simulation(inputs.as_of, years, city_pipeline, city_arrivals, required)


def summarize(sim: Simulation) -> pd.DataFrame:
    """One row per channel and fiscal year: percentiles of homes started that year and of
    cumulative homes since the first forecast year, each taken run by run."""
    rows = []
    parts = {
        "city_financed": (sim.city, sim.city_pipeline, sim.city_arrivals),
        "required_share": (sim.required_share, None, sim.required_share),
        "all": (sim.total, sim.city_pipeline, sim.city_arrivals + sim.required_share),
    }
    for channel, (matrix, pipeline, arrivals) in parts.items():
        p10, p50, p90 = percentile_rows(matrix)
        c10, c50, c90 = percentile_rows(np.cumsum(matrix, axis=1))
        pipe50 = np.median(pipeline, axis=0) if pipeline is not None else None
        arr50 = np.median(arrivals, axis=0)
        for i, year in enumerate(sim.fiscal_years):
            rows.append(
                {
                    "fiscal_year": int(year),
                    "channel": channel,
                    "p10": round(float(p10[i])),
                    "p50": round(float(p50[i])),
                    "p90": round(float(p90[i])),
                    "first_fiscal_year": int(sim.fiscal_years[0]),
                    "cumulative_p10": round(float(c10[i])),
                    "cumulative_p50": round(float(c50[i])),
                    "cumulative_p90": round(float(c90[i])),
                    "pipeline_p50": round(float(pipe50[i])) if pipe50 is not None else None,
                    "arrivals_p50": round(float(arr50[i])),
                }
            )
    return pd.DataFrame(rows)
