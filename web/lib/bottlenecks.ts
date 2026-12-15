// Words for the bottleneck flags and the reform scorecard. The codes come from
// pipeline/pipeline/model/flags.py; every code a person might see has a label here, typed so a
// new code fails the type check until it gets one.

import { date, duration, homes, percent } from "@/lib/format";

// ---------------------------------------------------------------- bottleneck flags

export type MeasureKey = "median_days" | "flow_ratio" | "queue_trend" | "stalled_share" | "real_clock_share";
export type MeasureStatus = "red" | "clear" | "not_measured" | "context";

export type StageFlag = {
  stage: string;
  stageOrder: number;
  redCount: number;
  measuredCount: number;
  flagThreshold: number;
  isFlagged: boolean;
  windowStart: string;
  windowEnd: string;
  note: string | null;
  runAt: string;
};

export type StageMeasure = {
  stage: string;
  stageOrder: number;
  measure: MeasureKey;
  measureOrder: number;
  value: number | null;
  threshold: number | null;
  redWhen: "above" | "below" | null;
  comparedWith: string | null;
  sourceUrl: string | null;
  sourceName: string | null;
  status: MeasureStatus;
  basisCount: number;
  population: string;
  note: string | null;
  windowEnd: string;
};

export const MEASURE_LABELS: Record<MeasureKey, string> = {
  median_days: "Median time in the stage",
  flow_ratio: "Flow",
  queue_trend: "Queue trend",
  stalled_share: "Stalled projects",
  real_clock_share: "Share of the real clock",
};

/** The marker beside each measure: an icon and a word, so status never rests on color alone. */
export const MEASURE_STATUS: Record<MeasureStatus, { label: string; icon: string }> = {
  red: { label: "Past its threshold", icon: "▲" },
  clear: { label: "Within its threshold", icon: "✓" },
  not_measured: { label: "Not measured", icon: "–" },
  context: { label: "Context only", icon: "○" },
};

/** The day six months before the window's last day, as the queue trend compares (the last day of a month maps to the last day of the earlier month). */
export function queueComparedOn(windowEnd: string): string {
  const [y, m, d] = windowEnd.split("-").map(Number);
  const lastOfMonth = new Date(Date.UTC(y, m, 0)).getUTCDate() === d;
  const earlier = lastOfMonth ? new Date(Date.UTC(y, m - 6, 0)) : new Date(Date.UTC(y, m - 7, d));
  return earlier.toISOString().slice(0, 10);
}

function perHundred(ratio: number): string {
  return (Math.round(ratio * 1000) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/** What the measure found, as a sentence. */
export function measureValueText(m: StageMeasure): string {
  if (m.value == null) return m.note?.startsWith("Not measured") ? m.note : "Not measured yet.";
  switch (m.measure) {
    case "median_days":
      return `Half took longer than ${duration(m.value)}${m.value >= 1000 ? ` (${homes(Math.round(m.value))} days)` : ""}.`;
    case "flow_ratio":
      return `${perHundred(m.value)} homes left the stage for every 100 that entered.`;
    case "queue_trend":
      return `Homes waiting in the stage ${m.value >= 0 ? "up" : "down"} ${percent(Math.abs(m.value))} from ${date(queueComparedOn(m.windowEnd))}.`;
    case "stalled_share":
      return `${percent(m.value)} of projects waiting have stalled: they have waited longer than 80 percent of past projects took, with no new public record.`;
    case "real_clock_share":
      return `Its median is ${percent(m.value)} of the median real clock.`;
  }
}

/** When the measure would be past its threshold. */
export function measureThresholdText(m: StageMeasure): string | null {
  if (m.status === "context") return "Context only: never flags a stage. Stages overlap, so these shares don't add up to one.";
  if (m.threshold == null) return null;
  switch (m.measure) {
    case "median_days":
      return `Past its threshold above ${duration(m.threshold)}, the ${m.comparedWith ?? "published benchmark"}.`;
    case "flow_ratio":
      return `Past its threshold below ${perHundred(m.threshold)} for every 100.`;
    case "queue_trend":
      return `Past its threshold when up more than ${percent(m.threshold)}.`;
    case "stalled_share":
      return `Past its threshold above ${percent(m.threshold)}.`;
    case "real_clock_share":
      return null;
  }
}

/** How many projects or buildings stand behind the measure. */
export function measureBasisText(m: StageMeasure): string | null {
  if (m.basisCount <= 0) return null;
  const n = homes(m.basisCount);
  switch (m.measure) {
    case "median_days":
      return `From ${n} projects or buildings that left the stage in the 12 months.`;
    case "flow_ratio":
      return `From ${n} arrivals and departures in the 12 months.`;
    case "queue_trend":
    case "stalled_share":
      return `${n} projects or buildings waiting on ${date(m.windowEnd)}.`;
    case "real_clock_share":
      return `From ${n} projects or buildings that left the stage since 2014.`;
  }
}

// The pipeline's words for the group a measure counts (POPULATION_WORDS in flags.py).
const POPULATION_TEXT: Record<string, string | null> = {
  none: null,
  "all new construction": null,
  "rezoning path only": "Counts projects on the rezoning path only.",
  "city-financed only": "Counts city-financed buildings only.",
};

/** The group a measure counts, when it isn't every new construction project. */
export function populationText(m: StageMeasure): string | null {
  return m.population in POPULATION_TEXT ? POPULATION_TEXT[m.population] : `Counts ${m.population}.`;
}

export function stageStatusText(flag: StageFlag): string {
  if (flag.measuredCount < flag.flagThreshold) return "Not measured yet";
  const of = `${flag.redCount} of ${flag.measuredCount} measures past their thresholds`;
  return flag.isFlagged ? `Flagged: ${of}` : `Not flagged: ${of}`;
}

// ---------------------------------------------------------------- reforms

export type ReformStatus = "not_tracked" | "no_start_date" | "not_started" | "too_early" | "within_target" | "above_target";
export type ReformCoverage = "all" | "fast_track_districts" | "publicly_financed";

export type Reform = {
  reformId: string;
  name: string;
  stage: string;
  appliesTo: ReformCoverage;
  targetDays: number | null;
  targetText: string;
  baselineDays: number | null;
  baselineText: string;
  startDate: string | null;
  startBasis: string | null;
  status: ReformStatus;
  recentMedianDays: number | null;
  recentSpans: number;
  sinceStartMedianDays: number | null;
  sinceStartSpans: number;
  source: string;
  sourceUrl: string;
  windowEnd: string;
  note: string | null;
  runAt: string;
};

/** A median needs this many projects or buildings behind it (pipeline/config/model.yaml, reform_min_spans and min_spans). */
export const MIN_SPANS = 10;

export const REFORM_COVERAGE: Record<ReformCoverage, string> = {
  all: "Every new project in the stage",
  fast_track_districts: "Eligible rezonings in the 12 Fast Track districts",
  publicly_financed: "Publicly financed projects",
};

export function reformStatusText(r: Pick<Reform, "status" | "startDate">): string {
  switch (r.status) {
    case "not_tracked":
      return "Not tracked in our sources";
    case "no_start_date":
      return "No start date published";
    case "not_started":
      return r.startDate ? `Starts ${date(r.startDate)}` : "Not started";
    case "too_early":
      return "Too early to judge";
    case "within_target":
      return "Within target";
    case "above_target":
      return "Above target";
  }
}

/** Our latest median for the reform's stage, or why there isn't one. */
export function reformMedianText(r: Pick<Reform, "status" | "recentMedianDays" | "recentSpans">): string {
  if (r.status === "not_tracked") return "Not tracked in our sources";
  if (r.recentMedianDays == null || r.recentSpans === 0) return "Not measured yet";
  if (r.recentSpans < MIN_SPANS) return `Too few to measure (${countText(r.recentSpans)} so far)`;
  return `${duration(r.recentMedianDays)} (${countText(r.recentSpans)})`;
}

export function reformHasMedian(r: Pick<Reform, "status" | "recentMedianDays" | "recentSpans">): boolean {
  return r.status !== "not_tracked" && r.recentMedianDays != null && r.recentSpans >= MIN_SPANS;
}

function countText(n: number): string {
  return `${homes(n)} ${n === 1 ? "project or building" : "projects or buildings"}`;
}

// ---------------------------------------------------------------- published benchmarks

const DAYS_PER: Record<string, number> = { days: 1, months: 365.25 / 12, years: 365.25 };

/**
 * How our median compares with a published stage time: within a published range, close (within a
 * quarter of a single published figure), shorter or longer. Not comparable while most of our
 * dates are estimated. Units are days, months or years.
 */
export function benchmarkVerdict(b: {
  ourMedianDays: number | null;
  ourEstimatedShare: number | null;
  valueLow: number | null;
  valueHigh: number | null;
  unit: string;
}): string {
  const per = DAYS_PER[b.unit];
  if (b.ourMedianDays == null || per == null || (b.valueLow == null && b.valueHigh == null)) return "Not measured yet";
  if ((b.ourEstimatedShare ?? 0) >= 0.5) return "Not yet comparable: our dates here are still estimated";
  const low = (b.valueLow ?? b.valueHigh!) * per;
  const high = (b.valueHigh ?? b.valueLow!) * per;
  const m = b.ourMedianDays;
  if (high > low) return m < low ? "Shorter than published" : m > high ? "Longer than published" : "Within the published range";
  if (Math.abs(m - high) <= 0.25 * high) return "Close: within a quarter of the published figure";
  return m < high ? "Shorter than published" : "Longer than published";
}
