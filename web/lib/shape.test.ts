import { describe, expect, it } from "vitest";
import {
  addDays,
  axisPosition,
  fanSeries,
  managementReportDeadlines,
  miniTimeline,
  nextQuarterlyRelease,
  pageCount,
  parseProjectFilters,
  pipelineStages,
  projectFiltersQuery,
  rampBars,
  rampTotals,
  swimlaneDomain,
  swimlaneGroups,
  type PipelineRow,
  type TimelineRow,
} from "@/lib/shape";

describe("project filters", () => {
  it("falls back to all projects for anything unknown", () => {
    const f = parseProjectFilters({ borough: "9", channel: "both", sort: "random", page: "-2", grade: "D" });
    expect(f).toEqual({ q: "", borough: null, channel: null, path: null, grade: null, status: null, sort: "newest", page: 1 });
  });

  it("reads valid filters and trims the search", () => {
    const f = parseProjectFilters({ q: "  webb ", borough: "2", channel: "required_share", path: "rezoning", grade: "none", status: "candidate", sort: "homes", page: "3" });
    expect(f).toEqual({ q: "webb", borough: 2, channel: "required_share", path: "rezoning", grade: "none", status: "candidate", sort: "homes", page: 3 });
  });

  it("takes the first value when a filter repeats", () => {
    expect(parseProjectFilters({ borough: ["3", "4"] }).borough).toBe(3);
  });

  it("writes links without defaults, so equal views share one address", () => {
    const f = parseProjectFilters({});
    expect(projectFiltersQuery(f)).toBe("");
    expect(projectFiltersQuery(f, { borough: 2, page: 2 })).toBe("?borough=2&page=2");
    expect(projectFiltersQuery(parseProjectFilters({ q: "a b" }))).toBe("?q=a+b");
  });

  it("counts pages", () => {
    expect(pageCount(3364)).toBe(68);
    expect(pageCount(0)).toBe(1);
  });
});

describe("ramp bars", () => {
  const rows = [
    { fiscalYear: 2020, channel: "city_financed", highHomes: 999, bestGuessHomes: 0 },
    { fiscalYear: 2022, channel: "city_financed", highHomes: 4702, bestGuessHomes: 0 },
    { fiscalYear: 2022, channel: "required_share", highHomes: 0, bestGuessHomes: 6250 },
    { fiscalYear: 2026, channel: "city_financed", highHomes: 6403, bestGuessHomes: 0 },
    { fiscalYear: 2026, channel: "required_share", highHomes: 0, bestGuessHomes: 6547 },
    { fiscalYear: 2027, channel: "required_share", highHomes: 100, bestGuessHomes: 40 },
    { fiscalYear: 2027, channel: "city_financed", highHomes: 300, bestGuessHomes: 0 },
  ];

  it("shows years before the pledge as one gray bar each, starting five years back", () => {
    const bars = rampBars(rows, 2027);
    const before = bars.filter((b) => b.segment === "before");
    expect(before).toEqual([
      { fiscalYear: 2022, segment: "before", bestGuess: false, homes: 10952 },
      { fiscalYear: 2026, segment: "before", bestGuess: false, homes: 12950 },
    ]);
  });

  it("splits pledge years by channel, with best-guess homes as their own piece", () => {
    const pledge = rampBars(rows, 2027).filter((b) => b.segment !== "before");
    expect(pledge).toEqual([
      { fiscalYear: 2027, segment: "city_financed", bestGuess: false, homes: 300 },
      { fiscalYear: 2027, segment: "required_share", bestGuess: false, homes: 100 },
      { fiscalYear: 2027, segment: "required_share", bestGuess: true, homes: 40 },
    ]);
    expect(rampTotals(rampBars(rows, 2027)).get(2027)).toBe(440);
  });
});

describe("fan series", () => {
  it("starts at zero the year before the pledge and carries the cumulative target", () => {
    const series = fanSeries(
      [
        { fiscalYear: 2028, cumulativeP10: 21536, cumulativeP50: 27821, cumulativeP90: 35070 },
        { fiscalYear: 2027, cumulativeP10: 9873, cumulativeP50: 14310, cumulativeP90: 19492 },
      ],
      [{ fiscalYear: 2027, cumulativeTarget: 14000 }],
    );
    expect(series[0]).toEqual({ fiscalYear: 2026, low: 0, middle: 0, high: 0, target: 0 });
    expect(series[1]).toEqual({ fiscalYear: 2027, low: 9873, middle: 14310, high: 19492, target: 14000 });
    expect(series[2].target).toBeNull();
  });

  it("is empty without a forecast", () => {
    expect(fanSeries([], [])).toEqual([]);
  });
});

describe("pipeline stages", () => {
  const row = (stage: string, order: number, channel: string, homes: number): PipelineRow => ({
    stage,
    stageOrder: order,
    overlapsOtherStages: stage === "permitting",
    channel,
    projects: 1,
    homes,
    estimatedHomes: 0,
    medianDaysInStage: 10,
    p80Days: 20,
    homesPast80thPercentile: 0,
  });

  it("orders stages and splits homes by channel", () => {
    const stages = pipelineStages([
      row("construction", 5, "all", 16338),
      row("construction", 5, "city_financed", 12780),
      row("construction", 5, "required_share", 3558),
      row("permitting", 4, "all", 670),
      row("permitting", 4, "city_financed", 221),
    ]);
    expect(stages.map((s) => s.stage)).toEqual(["permitting", "construction"]);
    expect(stages[0].overlaps).toBe(true);
    expect(stages[0].byChannel).toEqual([
      { channel: "city_financed", homes: 221, share: 221 / 670 },
      { channel: "required_share", homes: 0, share: 0 },
    ]);
    expect(stages[1].byChannel[0].share).toBeCloseTo(0.782, 3);
  });
});

describe("timelines", () => {
  const axis = { start: 2010, end: 2027 };

  it("places and clamps dates on the axis", () => {
    expect(axisPosition("2010-01-01", axis)).toBe(0);
    expect(axisPosition("1999-05-01", axis)).toBe(0);
    expect(axisPosition("2030-01-01", axis)).toBe(1);
    expect(axisPosition("2018-07-02", axis)).toBeCloseTo(8.5 / 17, 2);
  });

  it("draws before and after the start, running open spans to the as-of day", () => {
    const segments = miniTimeline({ firstTrace: "2018-04-23", started: "2019-06-26", finished: null }, "2026-12-13", axis);
    expect(segments.map((s) => s.kind)).toEqual(["before_start", "after_start"]);
    expect(segments[1].left + segments[1].width).toBeCloseTo(axisPosition("2026-12-13", axis), 5);
  });

  it("marks a span cut off at the left edge, and draws candidates up to today", () => {
    const [segment] = miniTimeline({ firstTrace: "2004-03-01", started: null, finished: null }, "2026-12-13", axis);
    expect(segment.kind).toBe("before_start");
    expect(segment.clipped).toBe(true);
    expect(segment.left).toBe(0);
  });

  const tl = (part: Partial<TimelineRow>): TimelineRow => ({
    buildingId: null,
    address: null,
    kind: "stage",
    item: "construction",
    startsOn: "2019-06-26",
    endsOn: "2022-03-14",
    isOpen: false,
    isEstimated: false,
    ...part,
  });

  it("puts land use and pre-development on the whole project and the rest on buildings", () => {
    const groups = swimlaneGroups(
      [
        tl({ buildingId: "b2", address: "108-75 62 DRIVE", item: "construction", startsOn: "2019-06-27" }),
        tl({ buildingId: "b1", address: "62-11 108 STREET", item: "construction" }),
        tl({ item: "predevelopment", startsOn: "2018-04-23", endsOn: "2019-06-26" }),
        tl({ kind: "milestone", item: "first_public_trace", startsOn: "2018-04-23", endsOn: null }),
        tl({ buildingId: "b1", kind: "milestone", item: "started", endsOn: null }),
        tl({ buildingId: "b1", item: "real_clock", startsOn: "2018-04-23" }),
        tl({ buildingId: "b1", item: "lease_up", startsOn: "2022-03-14", endsOn: null, isOpen: true, isEstimated: true }),
      ],
      "2026-12-13",
    );
    expect(groups.map((g) => g.key)).toEqual(["project", "b1", "b2"]);
    expect(groups[0].spans.map((s) => s.lane)).toEqual(["predevelopment"]);
    expect(groups[0].points.map((p) => p.item)).toEqual(["first_public_trace"]);
    expect(groups[1].spans.map((s) => s.lane)).toEqual(["construction", "lease_up"]);
    expect(groups[1].spans[1]).toMatchObject({ end: "2026-12-13", open: true, estimated: true });
    expect(swimlaneDomain(groups)).toEqual(["2018-01-01", "2027-01-01"]);
  });
});

describe("release timing", () => {
  it("moves dates by calendar days", () => {
    expect(addDays("2026-07-01", 874)).toBe("2028-11-21");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("expects the next quarter at the last release's pace", () => {
    // Data through June 30, 2026 were published September 30, 2026: 92 days later.
    expect(nextQuarterlyRelease("2026-06-30", "2026-09-30")).toEqual({
      coversThrough: "2026-09-30",
      expectedOn: "2026-12-31",
      lagDays: 92,
    });
    expect(nextQuarterlyRelease("2026-12-31", "2027-03-15")?.coversThrough).toBe("2027-03-31");
  });

  it("gives nothing without both dates", () => {
    expect(nextQuarterlyRelease(null, "2026-09-30")).toBeNull();
    expect(nextQuarterlyRelease("2026-06-30", undefined)).toBeNull();
  });
});

describe("management report deadlines", () => {
  it("puts the preliminary report in January and the full report in the September after the year", () => {
    expect(managementReportDeadlines(2027)).toEqual({ preliminary: "2027-01-30", full: "2027-09-17" });
  });
});
