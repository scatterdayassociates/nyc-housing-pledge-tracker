import { describe, expect, it } from "vitest";
import {
  benchmarkVerdict,
  measureBasisText,
  measureThresholdText,
  measureValueText,
  populationText,
  queueComparedOn,
  reformHasMedian,
  reformMedianText,
  reformStatusText,
  stageStatusText,
  type StageFlag,
  type StageMeasure,
} from "@/lib/bottlenecks";

const measure = (over: Partial<StageMeasure>): StageMeasure => ({
  stage: "construction",
  stageOrder: 5,
  measure: "median_days",
  measureOrder: 1,
  value: 1141,
  threshold: 730.5,
  redWhen: "above",
  comparedWith: "published benchmark: just under two years on average",
  sourceUrl: "https://example.org",
  sourceName: "A report",
  status: "red",
  basisCount: 329,
  population: "all new construction",
  note: null,
  windowEnd: "2026-06-30",
  ...over,
});

describe("queue comparison day", () => {
  it("maps the last day of a month to the last day of the month six months earlier", () => {
    expect(queueComparedOn("2026-06-30")).toBe("2025-12-31");
    expect(queueComparedOn("2026-09-30")).toBe("2026-03-31");
    expect(queueComparedOn("2026-08-31")).toBe("2026-02-28");
  });
  it("keeps the day otherwise", () => {
    expect(queueComparedOn("2026-06-15")).toBe("2025-12-15");
  });
});

describe("measure wording", () => {
  it("puts each measure in a plain sentence", () => {
    expect(measureValueText(measure({}))).toBe("Half took longer than 3.1 years (1,141 days).");
    expect(measureValueText(measure({ value: 205 }))).toBe("Half took longer than 205 days.");
    expect(measureValueText(measure({ measure: "flow_ratio", value: 0.896 }))).toBe("89.6 homes left the stage for every 100 that entered.");
    expect(measureValueText(measure({ measure: "flow_ratio", value: 1.1043 }))).toBe("110.4 homes left the stage for every 100 that entered.");
    expect(measureValueText(measure({ measure: "queue_trend", value: 0.94 }))).toBe("Homes waiting in the stage up 94 percent from December 31, 2025.");
    expect(measureValueText(measure({ measure: "queue_trend", value: -0.072 }))).toBe("Homes waiting in the stage down 7 percent from December 31, 2025.");
    expect(measureValueText(measure({ measure: "stalled_share", value: 0.333 }))).toMatch(/^33 percent of projects waiting have stalled/);
    expect(measureValueText(measure({ measure: "real_clock_share", value: 0.609, status: "context" }))).toBe("Its median is 61 percent of the median real clock.");
  });

  it("says why a measure is missing", () => {
    const note = "Not measured: projects enter our data only at their start, after this stage begins.";
    expect(measureValueText(measure({ value: null, status: "not_measured", note }))).toBe(note);
    expect(measureValueText(measure({ value: null, status: "not_measured", note: "Estimated dates are left out until enough are observed." }))).toBe("Not measured yet.");
  });

  it("states each threshold the way the measure reads", () => {
    expect(measureThresholdText(measure({}))).toBe("Past its threshold above 731 days, the published benchmark: just under two years on average.");
    expect(measureThresholdText(measure({ measure: "flow_ratio", threshold: 0.9 }))).toBe("Past its threshold below 90 for every 100.");
    expect(measureThresholdText(measure({ measure: "queue_trend", threshold: 0.15 }))).toBe("Past its threshold when up more than 15 percent.");
    expect(measureThresholdText(measure({ measure: "stalled_share", threshold: 0.25 }))).toBe("Past its threshold above 25 percent.");
    expect(measureThresholdText(measure({ measure: "real_clock_share", threshold: null, status: "context" }))).toMatch(/^Context only/);
    expect(measureThresholdText(measure({ measure: "stalled_share", threshold: null, status: "not_measured" }))).toBeNull();
  });

  it("names the group and the count behind a measure", () => {
    expect(populationText(measure({ population: "rezoning path only" }))).toBe("Counts projects on the rezoning path only.");
    expect(populationText(measure({ population: "city-financed only" }))).toBe("Counts city-financed buildings only.");
    expect(populationText(measure({ population: "none" }))).toBeNull();
    expect(populationText(measure({}))).toBeNull();
    expect(measureBasisText(measure({}))).toBe("From 329 projects or buildings that left the stage in the 12 months.");
    expect(measureBasisText(measure({ measure: "stalled_share", basisCount: 12 }))).toBe("12 projects or buildings waiting on June 30, 2026.");
    expect(measureBasisText(measure({ basisCount: 0 }))).toBeNull();
  });
});

describe("stage status", () => {
  const flag = (redCount: number, measuredCount: number, isFlagged: boolean): StageFlag => ({
    stage: "construction",
    stageOrder: 5,
    redCount,
    measuredCount,
    flagThreshold: 2,
    isFlagged,
    windowStart: "2025-07-01",
    windowEnd: "2026-06-30",
    note: null,
    runAt: "2026-12-14T19:50:12Z",
  });
  it("counts measures past their thresholds against those measured", () => {
    expect(stageStatusText(flag(2, 4, true))).toBe("Flagged: 2 of 4 measures past their thresholds");
    expect(stageStatusText(flag(1, 4, false))).toBe("Not flagged: 1 of 4 measures past their thresholds");
    expect(stageStatusText(flag(0, 0, false))).toBe("Not measured yet");
  });
});

describe("reforms", () => {
  it("words every status", () => {
    expect(reformStatusText({ status: "not_started", startDate: "2027-01-01" })).toBe("Starts January 1, 2027");
    expect(reformStatusText({ status: "no_start_date", startDate: null })).toBe("No start date published");
    expect(reformStatusText({ status: "not_tracked", startDate: null })).toBe("Not tracked in our sources");
    expect(reformStatusText({ status: "too_early", startDate: "2027-01-01" })).toBe("Too early to judge");
    expect(reformStatusText({ status: "within_target", startDate: "2027-01-01" })).toBe("Within target");
    expect(reformStatusText({ status: "above_target", startDate: "2027-01-01" })).toBe("Above target");
  });

  it("shows our median only with enough projects behind it", () => {
    expect(reformMedianText({ status: "no_start_date", recentMedianDays: 328, recentSpans: 135 })).toBe("328 days (135 projects or buildings)");
    expect(reformMedianText({ status: "not_started", recentMedianDays: 213, recentSpans: 3 })).toBe("Too few to measure (3 projects or buildings so far)");
    expect(reformMedianText({ status: "not_tracked", recentMedianDays: null, recentSpans: 0 })).toBe("Not tracked in our sources");
    expect(reformMedianText({ status: "no_start_date", recentMedianDays: null, recentSpans: 0 })).toBe("Not measured yet");
    expect(reformHasMedian({ status: "no_start_date", recentMedianDays: 362, recentSpans: 19 })).toBe(true);
    expect(reformHasMedian({ status: "not_started", recentMedianDays: 213, recentSpans: 3 })).toBe(false);
  });
});

describe("published benchmarks", () => {
  const row = (ourMedianDays: number | null, valueLow: number | null, valueHigh: number | null, unit = "years", ourEstimatedShare = 0) => ({
    ourMedianDays,
    ourEstimatedShare,
    valueLow,
    valueHigh,
    unit,
  });
  it("compares our median with a single published figure", () => {
    expect(benchmarkVerdict(row(908, 2.4, 2.4))).toBe("Close: within a quarter of the published figure");
    expect(benchmarkVerdict(row(845, null, 2))).toBe("Close: within a quarter of the published figure");
    expect(benchmarkVerdict(row(1770, 9.7, 9.7))).toBe("Shorter than published");
    expect(benchmarkVerdict(row(231, 730, 730, "days"))).toBe("Shorter than published");
    expect(benchmarkVerdict(row(1200, 730, 730, "days"))).toBe("Longer than published");
  });
  it("compares our median with a published range", () => {
    expect(benchmarkVerdict(row(623, 5, 7))).toBe("Shorter than published");
    expect(benchmarkVerdict(row(2200, 5, 7))).toBe("Within the published range");
    expect(benchmarkVerdict(row(3000, 5, 7))).toBe("Longer than published");
  });
  it("waits while our dates are estimated or missing", () => {
    expect(benchmarkVerdict(row(210, 210, 210, "days", 1))).toBe("Not yet comparable: our dates here are still estimated");
    expect(benchmarkVerdict(row(null, 2, 2))).toBe("Not measured yet");
  });
});
