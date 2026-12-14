// Pure functions that turn database rows into what the screens draw. No database, no React,
// so every one of them is tested in shape.test.ts.

import { yearFraction } from "@/lib/format";
import { CHANNELS, type Channel } from "@/lib/labels";

// ---------------------------------------------------------------- project list filters

export const SORTS = ["newest", "homes", "clock"] as const;
export const STATUSES = ["started", "finished", "candidate"] as const;
export const GRADES = ["A", "B", "C", "none"] as const;
export const PATHS = ["rezoning", "as_of_right", "unknown"] as const;
export const PAGE_SIZE = 50;

export type ProjectFilters = {
  q: string;
  borough: number | null;
  channel: Channel | null;
  path: (typeof PATHS)[number] | null;
  grade: (typeof GRADES)[number] | null;
  status: (typeof STATUSES)[number] | null;
  sort: (typeof SORTS)[number];
  page: number;
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function oneOf<T extends string>(value: string, allowed: readonly T[]): T | null {
  return (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/** Normalize the address bar into filters. Anything unknown falls back to "all". */
export function parseProjectFilters(params: SearchParams): ProjectFilters {
  const borough = Number(first(params.borough));
  const page = Number(first(params.page));
  return {
    q: first(params.q).slice(0, 80),
    borough: Number.isInteger(borough) && borough >= 1 && borough <= 5 ? borough : null,
    channel: oneOf(first(params.channel), CHANNELS),
    path: oneOf(first(params.path), PATHS),
    grade: oneOf(first(params.grade), GRADES),
    status: oneOf(first(params.status), STATUSES),
    sort: oneOf(first(params.sort), SORTS) ?? "newest",
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, 10_000) : 1,
  };
}

/** The address-bar form of filters, leaving out defaults so equal views share one link. */
export function projectFiltersQuery(filters: ProjectFilters, changes: Partial<ProjectFilters> = {}): string {
  const f = { ...filters, ...changes };
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.borough) params.set("borough", String(f.borough));
  if (f.channel) params.set("channel", f.channel);
  if (f.path) params.set("path", f.path);
  if (f.grade) params.set("grade", f.grade);
  if (f.status) params.set("status", f.status);
  if (f.sort !== "newest") params.set("sort", f.sort);
  if (f.page > 1) params.set("page", String(f.page));
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

// ---------------------------------------------------------------- ramp chart

export type YearlyStartRow = {
  fiscalYear: number;
  channel: string;
  highHomes: number;
  bestGuessHomes: number;
};

export type RampBar = {
  fiscalYear: number;
  /** "before" for years before the pledge, otherwise the channel. */
  segment: "before" | Channel;
  bestGuess: boolean;
  homes: number;
};

/**
 * Bars for the ramp chart: the `yearsBefore` years before the pledge as one gray bar each,
 * then pledge years split by channel, with best-guess homes as their own hatched piece.
 */
export function rampBars(rows: YearlyStartRow[], firstPledgeYear: number, yearsBefore = 5): RampBar[] {
  const bars: RampBar[] = [];
  const before = new Map<number, number>();
  for (const row of rows) {
    if (row.fiscalYear < firstPledgeYear - yearsBefore) continue;
    const total = row.highHomes + row.bestGuessHomes;
    if (row.fiscalYear < firstPledgeYear) {
      before.set(row.fiscalYear, (before.get(row.fiscalYear) ?? 0) + total);
      continue;
    }
    const channel = row.channel as Channel;
    if (!CHANNELS.includes(channel)) continue;
    if (row.highHomes > 0) bars.push({ fiscalYear: row.fiscalYear, segment: channel, bestGuess: false, homes: row.highHomes });
    if (row.bestGuessHomes > 0) bars.push({ fiscalYear: row.fiscalYear, segment: channel, bestGuess: true, homes: row.bestGuessHomes });
  }
  const beforeBars: RampBar[] = [...before]
    .sort(([a], [b]) => a - b)
    .map(([fiscalYear, homes]) => ({ fiscalYear, segment: "before", bestGuess: false, homes }));
  const order = (b: RampBar) => (b.segment === "city_financed" ? 0 : 1) * 2 + (b.bestGuess ? 1 : 0);
  return [...beforeBars, ...bars.sort((a, b) => a.fiscalYear - b.fiscalYear || order(a) - order(b))];
}

/** Total homes per fiscal year across the bars, for labels and tables. */
export function rampTotals(bars: RampBar[]): Map<number, number> {
  const totals = new Map<number, number>();
  for (const bar of bars) totals.set(bar.fiscalYear, (totals.get(bar.fiscalYear) ?? 0) + bar.homes);
  return totals;
}

// ---------------------------------------------------------------- fan chart

export type ForecastRow = {
  fiscalYear: number;
  cumulativeP10: number;
  cumulativeP50: number;
  cumulativeP90: number;
};

export type TargetRow = { fiscalYear: number; cumulativeTarget: number };

export type FanPoint = {
  fiscalYear: number;
  low: number;
  middle: number;
  high: number;
  target: number | null;
};

/** Cumulative band, middle and target, starting from zero at the end of the year before the pledge. */
export function fanSeries(forecast: ForecastRow[], targets: TargetRow[]): FanPoint[] {
  if (forecast.length === 0) return [];
  const sorted = [...forecast].sort((a, b) => a.fiscalYear - b.fiscalYear);
  const target = new Map(targets.map((t) => [t.fiscalYear, t.cumulativeTarget]));
  const start = sorted[0].fiscalYear - 1;
  return [
    { fiscalYear: start, low: 0, middle: 0, high: 0, target: 0 },
    ...sorted.map((row) => ({
      fiscalYear: row.fiscalYear,
      low: row.cumulativeP10,
      middle: row.cumulativeP50,
      high: row.cumulativeP90,
      target: target.get(row.fiscalYear) ?? null,
    })),
  ];
}

// ---------------------------------------------------------------- pipeline

export type PipelineRow = {
  stage: string;
  stageOrder: number;
  overlapsOtherStages: boolean;
  channel: string;
  projects: number;
  homes: number;
  estimatedHomes: number;
  medianDaysInStage: number | null;
  p80Days: number | null;
  homesPast80thPercentile: number;
};

export type PipelineStage = {
  stage: string;
  order: number;
  overlaps: boolean;
  homes: number;
  projects: number;
  estimatedHomes: number;
  medianDays: number | null;
  p80Days: number | null;
  homesPast: number;
  byChannel: { channel: Channel; homes: number; share: number }[];
};

/** One entry per stage, in order, from the "all" rows plus the per-channel split. */
export function pipelineStages(rows: PipelineRow[]): PipelineStage[] {
  const all = rows.filter((r) => r.channel === "all").sort((a, b) => a.stageOrder - b.stageOrder);
  return all.map((row) => {
    const byChannel = CHANNELS.map((channel) => {
      const homes = rows.find((r) => r.stage === row.stage && r.channel === channel)?.homes ?? 0;
      return { channel, homes, share: row.homes > 0 ? homes / row.homes : 0 };
    });
    return {
      stage: row.stage,
      order: row.stageOrder,
      overlaps: row.overlapsOtherStages,
      homes: row.homes,
      projects: row.projects,
      estimatedHomes: row.estimatedHomes,
      medianDays: row.medianDaysInStage,
      p80Days: row.p80Days,
      homesPast: row.homesPast80thPercentile,
      byChannel,
    };
  });
}

// ---------------------------------------------------------------- timelines

export type TimeAxis = { start: number; end: number };

/** Place a date on an axis, as a share of its width from 0 to 1, clamped to the axis. */
export function axisPosition(iso: string, axis: TimeAxis): number {
  const t = (yearFraction(iso) - axis.start) / (axis.end - axis.start);
  return Math.min(1, Math.max(0, t));
}

export type MiniSegment = {
  kind: "before_start" | "after_start";
  left: number;
  width: number;
  /** The span began before the axis does, so its left end is cut off. */
  clipped: boolean;
};

/**
 * The small timeline in the project list: from the first public record to the start, then from
 * the start to the finish (or to today for a project still under way).
 */
export function miniTimeline(
  item: { firstTrace: string | null; started: string | null; finished: string | null },
  asOf: string,
  axis: TimeAxis,
): MiniSegment[] {
  const segments: MiniSegment[] = [];
  const add = (kind: MiniSegment["kind"], from: string, to: string) => {
    const left = axisPosition(from, axis);
    const right = axisPosition(to, axis);
    if (right <= left) return;
    segments.push({ kind, left, width: right - left, clipped: yearFraction(from) < axis.start });
  };
  const beforeEnd = item.started ?? asOf;
  if (item.firstTrace && item.firstTrace < beforeEnd) add("before_start", item.firstTrace, beforeEnd);
  if (item.started) add("after_start", item.started, item.finished ?? asOf);
  return segments;
}

export type TimelineRow = {
  buildingId: string | null;
  address: string | null;
  kind: "milestone" | "stage";
  item: string;
  startsOn: string | null;
  endsOn: string | null;
  isOpen: boolean;
  isEstimated: boolean;
};

export type SwimSpan = { lane: string; start: string; end: string; open: boolean; estimated: boolean };
export type SwimPoint = { lane: string; item: string; date: string; estimated: boolean };
export type SwimGroup = { key: string; address: string | null; spans: SwimSpan[]; points: SwimPoint[] };

/** Stages drawn as lanes, in this order. The clocks are summaries and are not drawn. */
export const LANE_STAGES = ["precertification", "land_use_review", "predevelopment", "permitting", "construction", "lease_up"];
const PROJECT_MILESTONES = new Set(["first_public_trace", "review_filed", "landuse_filed", "landuse_certified", "landuse_approved"]);

/**
 * Swim lanes for a project page: one group for the whole project (land use and pre-development),
 * then one group per building. Open spans run to `asOf`.
 */
export function swimlaneGroups(rows: TimelineRow[], asOf: string): SwimGroup[] {
  const groups = new Map<string, SwimGroup>();
  const group = (row: TimelineRow, wholeProject: boolean) => {
    const key = wholeProject || !row.buildingId ? "project" : row.buildingId;
    let g = groups.get(key);
    if (!g) {
      g = { key, address: key === "project" ? null : row.address, spans: [], points: [] };
      groups.set(key, g);
    }
    return g;
  };
  for (const row of rows) {
    if (!row.startsOn) continue;
    if (row.kind === "stage") {
      if (!LANE_STAGES.includes(row.item)) continue;
      const wholeProject = ["precertification", "land_use_review", "predevelopment"].includes(row.item);
      group(row, wholeProject).spans.push({
        lane: row.item,
        start: row.startsOn,
        end: row.endsOn ?? asOf,
        open: row.isOpen || !row.endsOn,
        estimated: row.isEstimated,
      });
    } else {
      group(row, PROJECT_MILESTONES.has(row.item)).points.push({
        lane: "milestones",
        item: row.item,
        date: row.startsOn,
        estimated: row.isEstimated,
      });
    }
  }
  // Whole-project group first, then buildings by their first date.
  const firstDate = (g: SwimGroup) =>
    [...g.spans.map((s) => s.start), ...g.points.map((p) => p.date)].sort()[0] ?? "9999";
  return [...groups.values()].sort((a, b) =>
    a.key === "project" ? -1 : b.key === "project" ? 1 : firstDate(a).localeCompare(firstDate(b)),
  );
}

/** The time span every lane on a project page shares, padded to whole years. */
export function swimlaneDomain(groups: SwimGroup[]): [string, string] | null {
  const dates = groups.flatMap((g) => [...g.spans.flatMap((s) => [s.start, s.end]), ...g.points.map((p) => p.date)]).sort();
  if (dates.length === 0) return null;
  const firstYear = Number(dates[0].slice(0, 4));
  const lastYear = Number(dates[dates.length - 1].slice(0, 4));
  return [`${firstYear}-01-01`, `${lastYear + 1}-01-01`];
}

// ---------------------------------------------------------------- release timing

/** An ISO date (YYYY-MM-DD) moved by a number of days, in calendar terms with no time zone. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * When a quarterly dataset's next release should arrive, judged by its last one: the next release
 * covers the quarter after the one the data reach now, and comes the same number of days after
 * that quarter ends as the last release did.
 */
export function nextQuarterlyRelease(
  dataThrough: string | null | undefined,
  publishedOn: string | null | undefined,
): { coversThrough: string; expectedOn: string; lagDays: number } | null {
  if (!dataThrough || !publishedOn) return null;
  const [y, m] = dataThrough.slice(0, 10).split("-").map(Number);
  // Day 0 of a month is the last day of the month before it: the end of the next quarter.
  const coversThrough = new Date(Date.UTC(y, m + 3, 0)).toISOString().slice(0, 10);
  const lagDays = Math.round((Date.parse(publishedOn.slice(0, 10)) - Date.parse(dataThrough.slice(0, 10))) / 86_400_000);
  if (lagDays < 0) return null;
  return { coversThrough, expectedOn: addDays(coversThrough, lagDays), lagDays };
}

/**
 * Deadlines for the Mayor's Management Report covering a fiscal year, set by Section 12 of the
 * City Charter (seeds/datasets.yaml, city_charter_report_deadlines): the preliminary report by
 * January 30 within the fiscal year, the full report by September 17 after it ends.
 */
export function managementReportDeadlines(fy: number): { preliminary: string; full: string } {
  return { preliminary: `${fy}-01-30`, full: `${fy}-09-17` };
}
