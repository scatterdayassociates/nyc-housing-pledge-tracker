// Every read the web app makes. Each function reads only `mart` views or `core.counting_rules`,
// is cached until the nightly pipeline run expires DATA_TAG, and returns plain serializable
// values: numbers as numbers and dates as "YYYY-MM-DD" text.

import { cacheLife, cacheTag } from "next/cache";
import { DATA_TAG, db } from "@/lib/db";
import {
  PAGE_SIZE,
  type ForecastRow,
  type PipelineRow,
  type ProjectFilters,
  type TimelineRow,
  type YearlyStartRow,
} from "@/lib/shape";
import type { MixRow, PermitQuarterRow, QuarterlyActivityRow } from "@/lib/trends";
import type { Reform, StageFlag, StageMeasure } from "@/lib/bottlenecks";

function plain<T>(rows: readonly T[]): T[] {
  return rows.map((row) => ({ ...row }));
}

// ---------------------------------------------------------------- sources and as-of dates

export type Source = {
  sourceKey: string;
  kind: string;
  name: string;
  publisher: string | null;
  url: string | null;
  updatedOn: string | null;
  retrievedOn: string | null;
  /** The same moment with its time, "2026-12-16 03:41", in New York time. */
  retrievedAt: string | null;
  dataThrough: string | null;
};

export async function getSources(): Promise<Record<string, Source>> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<Source[]>`
    select source_key, kind, name, publisher, url,
      to_char(source_updated_at at time zone 'America/New_York', 'YYYY-MM-DD') as updated_on,
      to_char(retrieved_at at time zone 'America/New_York', 'YYYY-MM-DD') as retrieved_on,
      to_char(retrieved_at at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI') as retrieved_at,
      data_through::text as data_through
    from mart.meta`;
  return Object.fromEntries(plain(rows).map((row) => [row.sourceKey, row]));
}

// ---------------------------------------------------------------- scoreboard

export type Progress = {
  status: "awaiting_data" | "in_progress" | string;
  dataThrough: string | null;
  dataPublishedOn: string | null;
  pledgeFirstDay: string;
  pledgeLastDay: string;
  goalHomes: number;
  startedHomes: number;
  startedBestGuessHomes: number;
  finishedHomes: number;
  occupiedHomes: number;
  occupiedEstimatedHomes: number;
  expectedToDate: number | null;
  gapHomes: number | null;
  deeplyAffordableLow: number;
  deeplyAffordableHigh: number;
  deeplyAffordableGoal: number | null;
  formerlyHomelessHomes: number | null;
  formerlyHomelessGoal: number | null;
  formerlyHomelessLatestFiscalYear: number | null;
  formerlyHomelessLatestHomes: number | null;
  formerlyHomelessLatestReport: string | null;
  formerlyHomelessLatestSourceUrl: string | null;
  downPaymentAssistanceHomes: number;
  preservedHomes: number;
  preservedGoal: number | null;
  baselineFiscalYear: number;
  baselineStartedHomes: number | null;
  baselineCityCountHomes: number | null;
  lowestConfidence: string | null;
};

export async function getProgress(): Promise<Progress | null> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<Progress[]>`
    select status,
      data_through::text as data_through, data_published_on::text as data_published_on,
      pledge_first_day::text as pledge_first_day, pledge_last_day::text as pledge_last_day,
      goal_homes::float8 as goal_homes,
      started_homes::float8 as started_homes,
      started_best_guess_homes::float8 as started_best_guess_homes,
      finished_homes::float8 as finished_homes,
      occupied_homes::float8 as occupied_homes,
      occupied_estimated_homes::float8 as occupied_estimated_homes,
      expected_to_date::float8 as expected_to_date,
      gap_homes::float8 as gap_homes,
      deeply_affordable_low::float8 as deeply_affordable_low,
      deeply_affordable_high::float8 as deeply_affordable_high,
      deeply_affordable_goal::float8 as deeply_affordable_goal,
      formerly_homeless_homes::float8 as formerly_homeless_homes,
      formerly_homeless_goal::float8 as formerly_homeless_goal,
      formerly_homeless_latest_fiscal_year::int as formerly_homeless_latest_fiscal_year,
      formerly_homeless_latest_homes::float8 as formerly_homeless_latest_homes,
      formerly_homeless_latest_report, formerly_homeless_latest_source_url,
      down_payment_assistance_homes::float8 as down_payment_assistance_homes,
      preserved_homes::float8 as preserved_homes,
      preserved_goal::float8 as preserved_goal,
      baseline_fiscal_year::int as baseline_fiscal_year,
      baseline_started_homes::float8 as baseline_started_homes,
      baseline_city_count_homes::float8 as baseline_city_count_homes,
      lowest_confidence
    from mart.progress_to_date`;
  return rows.length ? plain(rows)[0] : null;
}

export type ChannelProgress = {
  channel: string;
  startedHighHomes: number;
  startedBestGuessHomes: number;
  finishedHomes: number;
  occupiedHomes: number;
  occupiedEstimatedHomes: number;
};

/** Pledge-year homes by channel, for the progress layers. */
export async function getPledgeProgressByChannel(): Promise<ChannelProgress[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<ChannelProgress[]>`
    select channel,
      coalesce(sum(started_homes) filter (where confidence = 'high'), 0)::float8 as started_high_homes,
      coalesce(sum(started_homes) filter (where confidence <> 'high'), 0)::float8 as started_best_guess_homes,
      coalesce(sum(finished_homes), 0)::float8 as finished_homes,
      coalesce(sum(occupied_homes), 0)::float8 as occupied_homes,
      coalesce(sum(occupied_estimated_homes), 0)::float8 as occupied_estimated_homes
    from mart.scoreboard_fy
    where is_pledge_year and counts = 'yes' and channel in ('city_financed', 'required_share')
    group by channel
    order by channel`;
  return plain(rows);
}

/** Homes started per fiscal year and channel, counted rules only, split by confidence. */
export async function getYearlyStarts(): Promise<YearlyStartRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<YearlyStartRow[]>`
    select fiscal_year::int as fiscal_year, channel,
      coalesce(sum(started_homes) filter (where confidence = 'high'), 0)::float8 as high_homes,
      coalesce(sum(started_homes) filter (where confidence <> 'high'), 0)::float8 as best_guess_homes
    from mart.scoreboard_fy
    where counts = 'yes'
    group by fiscal_year, channel
    order by fiscal_year, channel`;
  return plain(rows);
}

export type RampRow = {
  fiscalYear: number;
  targetHomes: number;
  targetKind: string;
  targetNote: string | null;
  targetSourceUrl: string | null;
  cumulativeTarget: number;
  dataCoverage: string;
  startedHomes: number | null;
  cumulativeStarted: number | null;
  lowestConfidence: string | null;
};

export async function getRamp(): Promise<RampRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<RampRow[]>`
    select fiscal_year::int as fiscal_year, target_homes::float8 as target_homes, target_kind,
      target_note, target_source_url, cumulative_target::float8 as cumulative_target,
      data_coverage, started_homes::float8 as started_homes,
      cumulative_started::float8 as cumulative_started, lowest_confidence
    from mart.ramp
    order by fiscal_year`;
  return plain(rows);
}

export type Forecast = {
  rows: (ForecastRow & { p10: number; p50: number; p90: number })[];
  runs: number | null;
  runOn: string | null;
  asOf: string | null;
};

/** The live forecast for all channels, "if today's pace continues". */
export async function getForecast(): Promise<Forecast> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<(Forecast["rows"][number] & { runs: number; runOn: string; asOf: string })[]>`
    select fiscal_year::int as fiscal_year, runs,
      p10::float8 as p10, p50::float8 as p50, p90::float8 as p90,
      cumulative_p10::float8 as cumulative_p10, cumulative_p50::float8 as cumulative_p50,
      cumulative_p90::float8 as cumulative_p90,
      to_char(run_at at time zone 'America/New_York', 'YYYY-MM-DD') as run_on,
      as_of::text as as_of
    from mart.forecast
    where kind = 'live' and scenario = 'as_is' and channel = 'all'
    order by fiscal_year`;
  const list = plain(rows);
  return {
    rows: list.map(({ fiscalYear, p10, p50, p90, cumulativeP10, cumulativeP50, cumulativeP90 }) => ({
      fiscalYear,
      p10,
      p50,
      p90,
      cumulativeP10,
      cumulativeP50,
      cumulativeP90,
    })),
    runs: list[0]?.runs ?? null,
    runOn: list[0]?.runOn ?? null,
    asOf: list[0]?.asOf ?? null,
  };
}

export type BacktestRow = {
  asOf: string;
  fiscalYear: number;
  p10: number;
  p50: number;
  p90: number;
  actualHomes: number | null;
  isWithinBand: boolean | null;
};

/** The back-test for every channel: city-financed, required share and all homes. */
export async function getBacktestByChannel(): Promise<(BacktestRow & { channel: string })[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<(BacktestRow & { channel: string })[]>`
    select channel, as_of::text as as_of, fiscal_year::int as fiscal_year,
      p10::float8 as p10, p50::float8 as p50, p90::float8 as p90,
      actual_homes::float8 as actual_homes, is_within_band
    from mart.forecast_backtest
    order by case channel when 'city_financed' then 1 when 'required_share' then 2 else 3 end, fiscal_year`;
  return plain(rows);
}

export async function getBacktest(): Promise<BacktestRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<BacktestRow[]>`
    select as_of::text as as_of, fiscal_year::int as fiscal_year,
      p10::float8 as p10, p50::float8 as p50, p90::float8 as p90,
      actual_homes::float8 as actual_homes, is_within_band
    from mart.forecast_backtest
    where channel = 'all'
    order by fiscal_year`;
  return plain(rows);
}

// ---------------------------------------------------------------- pipeline

export async function getPipeline(): Promise<{ rows: PipelineRow[]; asOf: string | null }> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<(PipelineRow & { asOf: string })[]>`
    select stage, stage_order, overlaps_other_stages, channel,
      projects::int as projects, homes::float8 as homes, estimated_homes::float8 as estimated_homes,
      median_days_in_stage, p80_days,
      homes_past_80th_percentile::float8 as homes_past_80th_percentile,
      as_of::text as as_of
    from mart.pipeline_now
    order by stage_order, channel`;
  const list = plain(rows);
  return { rows: list, asOf: list[0]?.asOf ?? null };
}

// ---------------------------------------------------------------- activity in a period

export type PeriodActivity = {
  finishedHomes: number;
  finishedBuildings: number;
  lotteryHomes: number;
  lotteryBuildings: number;
  approvedHomes: number;
  approvedProjects: number;
  approvedEstimated: boolean;
  newHomes: number;
  newProjects: number;
  newEstimated: boolean;
};

/**
 * What the daily and monthly sources recorded between two dates: homes finished, homes opened for
 * lottery applications, and homes in projects not yet started that were approved in land use
 * review or first appeared in public records. None of these is a start.
 */
export async function getPeriodActivity(first: string, last: string): Promise<PeriodActivity> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<PeriodActivity[]>`
    with m as (
      select * from mart.project_timeline
      where kind = 'milestone' and not is_estimated
        and starts_on between ${first}::date and ${last}::date
    )
    select
      coalesce(sum(building_homes) filter (where item = 'finished'), 0)::int as finished_homes,
      count(*) filter (where item = 'finished')::int as finished_buildings,
      coalesce(sum(building_homes) filter (where item = 'lottery_opened'), 0)::int as lottery_homes,
      count(*) filter (where item = 'lottery_opened')::int as lottery_buildings,
      coalesce(sum(project_homes) filter (where item = 'landuse_approved' and is_candidate), 0)::int as approved_homes,
      count(*) filter (where item = 'landuse_approved' and is_candidate)::int as approved_projects,
      coalesce(bool_or(homes_are_estimated) filter (where item = 'landuse_approved' and is_candidate), false) as approved_estimated,
      coalesce(sum(project_homes) filter (where item = 'first_public_trace' and is_candidate), 0)::int as new_homes,
      count(*) filter (where item = 'first_public_trace' and is_candidate)::int as new_projects,
      coalesce(bool_or(homes_are_estimated) filter (where item = 'first_public_trace' and is_candidate), false) as new_estimated
    from m`;
  return plain(rows)[0];
}

// ---------------------------------------------------------------- stage benchmarks

export type StageBenchmark = { closedSpans: number; buildings: number; medianDays: number | null; p80Days: number | null };

/** Past waiting times for one stage, path and kind of project, from closed spans. */
export async function getStageBenchmark(stage: string, path = "all", projectType = "all"): Promise<StageBenchmark | null> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<StageBenchmark[]>`
    select closed_spans::int as closed_spans, buildings::int as buildings,
      median_days::float8 as median_days, p80_days::float8 as p80_days
    from mart.stage_benchmarks
    where stage = ${stage} and path = ${path} and project_type = ${projectType}`;
  return plain(rows)[0] ?? null;
}

// ---------------------------------------------------------------- reconciliation

/** The newest fiscal year whose total homes started has an official figure to check against. */
export async function getLatestOfficialFiscalYear(): Promise<number | null> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<{ fiscalYear: number | null }[]>`
    select max(fiscal_year)::int as fiscal_year
    from mart.reconciliation
    where indicator = 'total_affordable_starts' and official is not null`;
  return plain(rows)[0]?.fiscalYear ?? null;
}

export type ReconciliationRow = {
  indicator: string;
  fiscalYear: number;
  ours: number;
  official: number;
  report: string;
  sourceUrl: string;
  difference: number;
  differenceShare: number | null;
  status: string;
  isGate: boolean;
  runAt: string;
};

/** Our home counts against the newest official report: homes started, new construction started and homes finished. */
export async function getReconciliation(): Promise<ReconciliationRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<ReconciliationRow[]>`
    select indicator, fiscal_year::int as fiscal_year, ours::float8 as ours, official::float8 as official,
      report, source_url, difference::float8 as difference, difference_share::float8 as difference_share,
      status, is_gate, run_at::text as run_at
    from mart.reconciliation
    where is_newest and unit = 'homes' and official is not null
      and indicator in ('total_affordable_starts', 'new_construction_starts', 'total_affordable_completions')
    order by fiscal_year desc, indicator`;
  return plain(rows);
}

// ---------------------------------------------------------------- bottlenecks and reforms

export async function getBottlenecks(): Promise<{ flags: StageFlag[]; measures: StageMeasure[] }> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const [flags, measures] = await Promise.all([
    db()<StageFlag[]>`
      select stage, stage_order::int as stage_order, red_count::int as red_count, measured_count::int as measured_count,
        flag_threshold::int as flag_threshold, is_flagged, window_start::text as window_start, window_end::text as window_end,
        note, run_at::text as run_at
      from mart.bottleneck_flags
      order by stage_order`,
    db()<StageMeasure[]>`
      select m.stage, m.stage_order::int as stage_order, m.measure, m.measure_order::int as measure_order,
        m.value::float8 as value, m.threshold::float8 as threshold, m.red_when, m.compared_with, m.source_url,
        b.source as source_name, m.status, m.basis_count::int as basis_count, m.population, m.note,
        m.window_end::text as window_end
      from mart.bottleneck_measures m
      left join mart.benchmark_comparison b on b.measure = m.benchmark_measure
      order by m.stage_order, m.measure_order`,
  ]);
  return { flags: plain(flags), measures: plain(measures) };
}

export async function getReforms(): Promise<Reform[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<Reform[]>`
    select r.reform_id, r.name, r.stage, r.applies_to, r.target_days::float8 as target_days, r.target_text,
      r.baseline_days::float8 as baseline_days, r.baseline_text, r.start_date::text as start_date, r.start_basis,
      r.status, r.recent_median_days::float8 as recent_median_days, coalesce(r.recent_spans, 0)::int as recent_spans,
      r.since_start_median_days::float8 as since_start_median_days, coalesce(r.since_start_spans, 0)::int as since_start_spans,
      r.source, r.source_url, r.window_end::text as window_end, r.note, r.run_at::text as run_at
    from mart.reform_scorecard r
    left join mart.bottleneck_flags f using (stage)
    order by f.stage_order nulls last, r.target_days nulls last, r.reform_id`;
  return plain(rows);
}

export type BenchmarkComparison = {
  measure: string;
  stage: string;
  projectType: string;
  ourMedianDays: number | null;
  ourP80Days: number | null;
  ourSpans: number | null;
  ourEstimatedShare: number | null;
  valueLow: number | null;
  valueHigh: number | null;
  unit: string;
  valueText: string;
  kind: string;
  source: string;
  sourceUrl: string;
};

/** Each published stage time beside our figure for the same stretch. */
export async function getBenchmarkComparison(): Promise<BenchmarkComparison[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<BenchmarkComparison[]>`
    select measure, stage, project_type, our_median_days::float8 as our_median_days, our_p80_days::float8 as our_p80_days,
      our_spans::int as our_spans, our_estimated_share::float8 as our_estimated_share,
      value_low::float8 as value_low, value_high::float8 as value_high, unit, value_text, kind, source, source_url
    from mart.benchmark_comparison
    where comparison_order is not null
    order by comparison_order`;
  return plain(rows);
}

// ---------------------------------------------------------------- counting rules

export type CountingRule = {
  ruleId: string;
  program: string;
  channel: string;
  counts: string;
  countsWhen: string | null;
  confidence: string;
  basis: string;
  sources: string[];
  lastChecked: string;
};

export async function getCountingRules(): Promise<CountingRule[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<CountingRule[]>`
    select rule_id, program, channel, counts, counts_when, confidence, basis, sources,
      last_checked::text as last_checked
    from core.counting_rules
    order by case counts when 'yes' then 0 when 'city_counts_no_new_home' then 1 else 2 end,
      case confidence when 'high' then 0 when 'medium_high' then 1 when 'medium' then 2 else 3 end,
      program`;
  return plain(rows).map((row) => ({ ...row, sources: [...row.sources] }));
}

// ---------------------------------------------------------------- projects

export type ProjectListItem = {
  projectId: string;
  projectName: string | null;
  address: string | null;
  borough: number | null;
  communityDistrict: number | null;
  channel: string | null;
  path: string | null;
  qualityGrade: string | null;
  isCandidate: boolean;
  projectHomes: number | null;
  homesAreEstimated: boolean;
  buildings: number;
  firstTrace: string | null;
  started: string | null;
  finished: string | null;
  realClockDays: number | null;
  realClockOpen: boolean;
};

export type ProjectList = {
  items: ProjectListItem[];
  total: number;
  allProjects: number;
  candidates: number;
  firstStart: string | null;
  asOf: string | null;
};

function likePattern(text: string): string {
  // Escape the wildcard characters so a search for "100%" means the text, not a pattern.
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; // language-lint-ignore: SQL pattern
}

/** One page of the project list. Filters arrive normalized, so equal views share a cache entry. */
export async function getProjectList(filters: ProjectFilters): Promise<ProjectList> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const sql = db();
  const none = sql``;
  const where = [
    filters.q
      ? sql`and project_id in (select project_id from mart.project_timeline
              where project_name ilike ${likePattern(filters.q)} or address ilike ${likePattern(filters.q)})`
      : none,
    filters.borough ? sql`and borough = ${filters.borough}` : none,
    filters.channel ? sql`and channel = ${filters.channel}` : none,
    filters.path ? sql`and path = ${filters.path}` : none,
    filters.grade === "none"
      ? sql`and quality_grade is null`
      : filters.grade
        ? sql`and quality_grade = ${filters.grade}`
        : none,
    filters.status === "started"
      ? sql`and not is_candidate`
      : filters.status === "finished"
        ? sql`and finished is not null`
        : filters.status === "candidate"
          ? sql`and is_candidate`
          : none,
  ];
  const order =
    filters.sort === "homes"
      ? sql`project_homes desc nulls last, project_id`
      : filters.sort === "clock"
        ? sql`real_clock_days desc nulls last, project_id`
        : sql`started desc nulls last, first_trace desc nulls last, project_id`;
  const rows = await sql<(ProjectListItem & { total: number })[]>`
    with p as (
      select project_id,
        max(project_name) as project_name,
        min(address) as address,
        max(borough)::int as borough,
        max(community_district)::int as community_district,
        max(channel) as channel,
        max(path) as path,
        max(quality_grade) as quality_grade,
        bool_or(is_candidate) as is_candidate,
        max(project_homes) as project_homes,
        bool_or(homes_are_estimated) as homes_are_estimated,
        count(distinct building_id)::int as buildings,
        min(starts_on) filter (where kind = 'milestone' and item = 'first_public_trace') as first_trace,
        min(starts_on) filter (where kind = 'milestone' and item = 'started') as started,
        min(starts_on) filter (where kind = 'milestone' and item = 'finished') as finished,
        max(days) filter (where kind = 'stage' and item = 'real_clock') as real_clock_days,
        coalesce(bool_or(is_open) filter (where kind = 'stage' and item = 'real_clock'), false) as real_clock_open
      from mart.project_timeline
      group by project_id
    )
    select project_id, project_name, address, borough, community_district, channel, path,
      quality_grade, is_candidate, project_homes, homes_are_estimated, buildings,
      first_trace::text as first_trace, started::text as started, finished::text as finished,
      real_clock_days, real_clock_open,
      (count(*) over ())::int as total
    from p
    where true ${where[0]} ${where[1]} ${where[2]} ${where[3]} ${where[4]} ${where[5]}
    order by ${order}
    limit ${PAGE_SIZE} offset ${(filters.page - 1) * PAGE_SIZE}`;
  const [summary] = await sql<{ allProjects: number; candidates: number; firstStart: string | null; asOf: string | null }[]>`
    select count(distinct project_id)::int as all_projects,
      (count(distinct project_id) filter (where is_candidate))::int as candidates,
      (min(starts_on) filter (where item = 'started'))::text as first_start,
      (select to_char(retrieved_at at time zone 'America/New_York', 'YYYY-MM-DD')
        from mart.meta where source_key = 'pipeline') as as_of
    from mart.project_timeline`;
  const items = plain(rows);
  return {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    items: items.map(({ total, ...item }) => item),
    total: items[0]?.total ?? 0,
    allProjects: summary?.allProjects ?? 0,
    candidates: summary?.candidates ?? 0,
    firstStart: summary?.firstStart ?? null,
    asOf: summary?.asOf ?? null,
  };
}

export type ProjectDetailRow = TimelineRow & {
  buildingHomes: number | null;
  days: number | null;
  datasetKey: string | null;
  sourceUrl: string | null;
  sourceName: string | null;
  sourcePublisher: string | null;
};

export type ProjectDetail = {
  projectId: string;
  projectName: string | null;
  borough: number | null;
  communityDistrict: number | null;
  channel: string | null;
  ruleId: string | null;
  confidence: string | null;
  program: string | null;
  counts: string | null;
  path: string | null;
  qualityGrade: string | null;
  isCandidate: boolean;
  projectHomes: number | null;
  homesAreEstimated: boolean;
  asOf: string | null;
  rows: ProjectDetailRow[];
};

export async function getProject(projectId: string): Promise<ProjectDetail | null> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const sql = db();
  const rows = await sql<(ProjectDetailRow & Omit<ProjectDetail, "rows" | "asOf">)[]>`
    select t.project_id, t.project_name, t.borough::int as borough,
      t.community_district::int as community_district, t.channel, t.rule_id, t.confidence,
      r.program, r.counts, t.path, t.quality_grade, t.is_candidate, t.project_homes,
      t.homes_are_estimated, t.building_id, t.address, t.building_homes, t.kind, t.item,
      t.starts_on::text as starts_on, t.ends_on::text as ends_on, t.is_open, t.is_estimated,
      t.days, t.dataset_key, t.source_url, m.name as source_name, m.publisher as source_publisher
    from mart.project_timeline t
    left join core.counting_rules r on r.rule_id = t.rule_id
    left join mart.meta m on m.source_key = t.dataset_key
    where t.project_id = ${projectId}
    order by t.starts_on nulls last, t.kind, t.item`;
  if (rows.length === 0) return null;
  const [asOfRow] = await sql<{ asOf: string | null }[]>`
    select to_char(retrieved_at at time zone 'America/New_York', 'YYYY-MM-DD') as as_of
    from mart.meta where source_key = 'pipeline'`;
  const list = plain(rows);
  const head = list[0];
  return {
    projectId: head.projectId,
    projectName: head.projectName,
    borough: head.borough,
    communityDistrict: head.communityDistrict,
    channel: head.channel,
    ruleId: head.ruleId,
    confidence: head.confidence,
    program: head.program,
    counts: head.counts,
    path: head.path,
    qualityGrade: head.qualityGrade,
    isCandidate: head.isCandidate,
    projectHomes: head.projectHomes,
    homesAreEstimated: head.homesAreEstimated,
    asOf: asOfRow?.asOf ?? null,
    rows: list.map((r) => ({
      buildingId: r.buildingId,
      address: r.address,
      buildingHomes: r.buildingHomes,
      kind: r.kind,
      item: r.item,
      startsOn: r.startsOn,
      endsOn: r.endsOn,
      isOpen: r.isOpen,
      isEstimated: r.isEstimated,
      days: r.days,
      datasetKey: r.datasetKey,
      sourceUrl: r.sourceUrl,
      sourceName: r.sourceName,
      sourcePublisher: r.sourcePublisher,
    })),
  };
}

/** Project pages built ahead of time: the largest projects. Others render on first visit. */
export async function getTopProjectIds(limit: number): Promise<string[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<{ projectId: string }[]>`
    select project_id from mart.project_timeline
    group by project_id
    order by max(project_homes) desc nulls last, project_id
    limit ${limit}`;
  return rows.map((r) => r.projectId);
}

// ---------------------------------------------------------------- quarterly trends and splits

/** Homes reaching each step, by fiscal quarter, from a fiscal year on. */
export async function getQuarterlyActivity(fromFiscalYear: number): Promise<QuarterlyActivityRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<QuarterlyActivityRow[]>`
    select fiscal_year::int as fiscal_year, quarter::int as quarter, first_day::text as first_day,
      last_day::text as last_day, step, coverage, homes::int as homes, units::int as units,
      has_estimated_homes, data_through::text as data_through
    from mart.quarterly_activity
    where fiscal_year >= ${fromFiscalYear}
    order by step_order, fiscal_year, quarter`;
  return plain(rows);
}

/** New building permits citywide, every new home, by fiscal quarter and borough. */
export async function getPermitsByQuarter(fromFiscalYear: number): Promise<PermitQuarterRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<PermitQuarterRow[]>`
    select fiscal_year::int as fiscal_year, quarter::int as quarter, first_day::text as first_day,
      last_day::text as last_day, borough::int as borough, jobs::int as jobs, homes::int as homes,
      coverage, data_through::text as data_through
    from mart.permits_quarterly
    where fiscal_year >= ${fromFiscalYear}
    order by fiscal_year, quarter, borough nulls last`;
  return plain(rows);
}

/** Homes started by fiscal year, split by income band, channel, zoning path and borough. */
export async function getHomesMix(fromFiscalYear: number): Promise<MixRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<MixRow[]>`
    select fiscal_year::int as fiscal_year, dimension, category, category_order::int as category_order,
      homes::int as homes, lowest_confidence
    from mart.homes_mix
    where fiscal_year >= ${fromFiscalYear}
    order by fiscal_year, dimension, category_order`;
  return plain(rows);
}

// ---------------------------------------------------------------- community districts

export type DistrictRow = {
  communityDistrict: number;
  borough: number;
  name: string | null;
  fastTrack: boolean;
  targetTotal2030: number | null;
  targetAffordable2030: number | null;
  startedHomesSincePledge: number;
  startedHomesLastFiveYears: number;
  lastFiveFirstFiscalYear: number | null;
  lastFiveLastFiscalYear: number | null;
  homesUnderConstruction: number;
  candidateHomesInReview: number;
  lowestConfidence: string | null;
};

/** One row per community district, for the Neighborhoods table. */
export async function getDistricts(): Promise<DistrictRow[]> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const rows = await db()<DistrictRow[]>`
    select community_district::int as community_district, borough::int as borough, name, fast_track,
      target_total_2030::int as target_total_2030, target_affordable_2030::int as target_affordable_2030,
      started_homes_since_pledge::int as started_homes_since_pledge,
      started_homes_last_five_years::int as started_homes_last_five_years,
      last_five_first_fiscal_year::int as last_five_first_fiscal_year,
      last_five_last_fiscal_year::int as last_five_last_fiscal_year,
      homes_under_construction::int as homes_under_construction,
      candidate_homes_in_review::int as candidate_homes_in_review, lowest_confidence
    from mart.district_progress
    order by community_district`;
  return plain(rows);
}
