import { describe, expect, it } from "vitest";
import {
  boroughLines,
  clipCeiling,
  districtsForHalf,
  dodge,
  doughnutArcs,
  firstMissingQuarter,
  fourQuarterAverage,
  lastWithData,
  mixParts,
  mixYears,
  parseDistrictSort,
  permitTotals,
  permitsByBorough,
  quarterPoints,
  quarterX,
  shareText,
  sortDistricts,
  wholeShares,
  type MixRow,
  type PermitQuarterRow,
  type Quarter,
  type QuarterlyActivityRow,
} from "@/lib/trends";

function row(fiscalYear: number, quarter: Quarter, homes: number | null, coverage: "full" | "partial" | "none" = "full"): QuarterlyActivityRow {
  return {
    fiscalYear,
    quarter,
    firstDay: "",
    lastDay: "",
    step: "started",
    coverage,
    homes,
    units: homes == null ? null : 1,
    hasEstimatedHomes: false,
    dataThrough: null,
  };
}

// Fiscal Year 2026 by quarter, from the production data (12,950 in all).
const FY2026 = [row(2026, 1, 1340), row(2026, 2, 5067), row(2026, 3, 1905), row(2026, 4, 4638)];

describe("quarterly series", () => {
  it("places each quarter in the middle of its slot on a fiscal-year axis", () => {
    expect(quarterX(2027, 1)).toBe(2027.125);
    expect(quarterX(2026, 4)).toBe(2026.875);
  });

  it("orders the points, drops older years and leaves quarters with no data empty", () => {
    const points = quarterPoints([row(2027, 1, null, "none"), ...FY2026.toReversed(), row(2025, 4, 3964)], 2026);
    expect(points.map((p) => [p.fiscalYear, p.quarter, p.homes])).toEqual([
      [2026, 1, 1340],
      [2026, 2, 5067],
      [2026, 3, 1905],
      [2026, 4, 4638],
      [2027, 1, null],
    ]);
    expect(firstMissingQuarter(points)).toMatchObject({ fiscalYear: 2027, quarter: 1 });
    expect(lastWithData(points)).toMatchObject({ fiscalYear: 2026, quarter: 4, homes: 4638 });
  });

  it("averages runs of four quarters, skipping runs that reach a partial or missing quarter", () => {
    const points = quarterPoints([...FY2026, row(2027, 1, 900, "partial")], 2026);
    expect(fourQuarterAverage(points)).toEqual([{ fiscalYear: 2026, quarter: 4, x: 2026.875, homes: 12950 / 4 }]);
    expect(firstMissingQuarter(points)).toBeNull();
  });

  it("adds permit rows up across boroughs", () => {
    const permit = (borough: number | null, homes: number, quarter: Quarter = 1): PermitQuarterRow => ({
      fiscalYear: 2027,
      quarter,
      firstDay: "2026-07-01",
      lastDay: "2026-09-30",
      borough,
      jobs: 1,
      homes,
      coverage: "full",
      dataThrough: "2026-11-30",
    });
    const rows = [permit(1, 1429), permit(2, 2511), permit(null, 10), permit(3, 5, 2)];
    expect(permitTotals(rows).map((r) => [r.quarter, r.jobs, r.homes])).toEqual([
      [1, 3, 3950],
      [2, 1, 5],
    ]);
    expect(permitsByBorough(rows, 2027)).toEqual([
      { borough: 2, homes: 2511, jobs: 1 },
      { borough: 1, homes: 1429, jobs: 1 },
      { borough: 3, homes: 5, jobs: 1 },
      { borough: null, homes: 10, jobs: 1 },
    ]);
  });

  it("stops the axis short of one far-off value, and only then", () => {
    // Spring 2022's 54,287 permitted homes would flatten every other quarter.
    expect(clipCeiling([4944, 7587, 12879, 54287, 9378])).toBe(16000);
    expect(clipCeiling([4257, 8288, 9378, null])).toBeNull();
    expect(clipCeiling([5])).toBeNull();
    expect(clipCeiling([1000, 2100])).toBe(1200);
    expect(clipCeiling([1000, 2000])).toBeNull();
  });
});

describe("shares and doughnuts", () => {
  it("rounds shares to whole numbers that add up to 100", () => {
    // Fiscal Year 2026 homes by income band.
    const bands = [3063, 2377, 4699, 597, 2176, 38];
    expect(wholeShares(bands)).toEqual([24, 18, 36, 5, 17, 0]);
    expect(wholeShares([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(wholeShares([0, 0])).toEqual([0, 0]);
    expect(wholeShares([5, 0])).toEqual([100, 0]);
  });

  it("says a small share is under 1 percent rather than zero", () => {
    expect(shareText(0, 38)).toBe("under 1 percent");
    expect(shareText(0, 0)).toBe("0 percent");
    expect(shareText(24, 3063)).toBe("24 percent");
  });

  it("draws one path per slice, skipping empty slices", () => {
    const arcs = doughnutArcs([6403, 0, 6547], 60, 40);
    expect(arcs.map((a) => a.index)).toEqual([0, 2]);
    // The first slice starts just right of the top, after half the gap.
    expect(arcs[0].path.startsWith("M 1 -59.99")).toBe(true);
    expect(arcs.every((a) => !a.fullRing && a.path.endsWith("Z"))).toBe(true);
  });

  it("marks a slice over half the ring as a large arc", () => {
    const [big, small] = doughnutArcs([10107, 2843], 60, 40);
    expect(big.path).toContain("A 60 60 0 1 1");
    expect(small.path).toContain("A 60 60 0 0 1");
  });

  it("draws a lone slice as a full ring and nothing when empty", () => {
    expect(doughnutArcs([0, 12950], 60, 40)).toEqual([{ index: 1, path: expect.stringContaining("A 40 40 0 1 0"), fullRing: true }]);
    expect(doughnutArcs([0, 0], 60, 40)).toEqual([]);
  });
});

describe("splits and boroughs", () => {
  const mix = (fiscalYear: number, dimension: string, category: string, categoryOrder: number, homes: number): MixRow => ({
    fiscalYear,
    dimension,
    category,
    categoryOrder,
    homes,
    lowestConfidence: "high",
  });
  const rows = [
    mix(2026, "channel", "required_share", 2, 6547),
    mix(2026, "channel", "city_financed", 1, 6403),
    mix(2025, "channel", "city_financed", 1, 4592),
    mix(2025, "channel", "required_share", 2, 8994),
    mix(2026, "path", "unknown", 3, 0),
    mix(2026, "borough", "2", 2, 4650),
    mix(2025, "borough", "2", 2, 4526),
    mix(2026, "borough", "5", 5, 85),
  ];

  it("adds a split up over the chosen years, in order, without empty parts", () => {
    expect(mixParts(rows, "channel", [2026])).toEqual([
      { category: "city_financed", homes: 6403 },
      { category: "required_share", homes: 6547 },
    ]);
    expect(mixParts(rows, "channel", [2025, 2026])).toEqual([
      { category: "city_financed", homes: 10995 },
      { category: "required_share", homes: 15541 },
    ]);
    expect(mixParts(rows, "path", [2026])).toEqual([]);
    expect(mixYears(rows)).toEqual([2025, 2026]);
  });

  it("lists every borough for every year, zero when none started", () => {
    const lines = boroughLines(rows, [2025, 2026]);
    expect(lines.map((l) => l.borough)).toEqual([1, 2, 3, 4, 5]);
    expect(lines[1].points).toEqual([
      { fiscalYear: 2025, homes: 4526 },
      { fiscalYear: 2026, homes: 4650 },
    ]);
    expect(lines[0].points.every((p) => p.homes === 0)).toBe(true);
  });

  it("counts how few districts hold half the homes", () => {
    expect(districtsForHalf([10, 40, 30, 20])).toBe(2);
    expect(districtsForHalf([25, 25, 25, 25])).toBe(2);
    expect(districtsForHalf([0, 0])).toBeNull();
  });

  it("reads the district table's sort from the address bar", () => {
    expect(parseDistrictSort({})).toEqual({ sort: "last_five", descending: true });
    expect(parseDistrictSort({ sort: "district" })).toEqual({ sort: "district", descending: false });
    expect(parseDistrictSort({ sort: "review", dir: "asc" })).toEqual({ sort: "review", descending: false });
    expect(parseDistrictSort({ sort: "nonsense" })).toEqual({ sort: "last_five", descending: true });
  });
});

describe("label dodging", () => {
  it("leaves labels alone when they are far enough apart", () => {
    expect(dodge([0, 50], 12)).toEqual([0, 50]);
  });

  it("spreads touching labels around their marks and keeps the input order", () => {
    expect(dodge([100, 100], 12)).toEqual([94, 106]);
    const placed = dodge([10, 5, 8], 10);
    expect(placed[1]).toBeLessThan(placed[2]);
    expect(placed[2]).toBeLessThan(placed[0]);
    expect(placed[0] - placed[2]).toBeCloseTo(10);
    expect(placed[2] - placed[1]).toBeCloseTo(10);
  });
});

describe("district table order", () => {
  const district = (communityDistrict: number, lastFive: number, target: number | null) => ({
    communityDistrict,
    startedHomesSincePledge: 0,
    startedHomesLastFiveYears: lastFive,
    homesUnderConstruction: 0,
    candidateHomesInReview: 0,
    targetTotal2030: target == null ? null : target * 4,
    targetAffordable2030: target,
  });
  const rows = [district(305, 6005, null), district(101, 0, 500), district(205, 4205, 900), district(204, 4205, null)];

  it("sorts by the chosen column, breaking ties by district number", () => {
    expect(sortDistricts(rows, "last_five", true).map((d) => d.communityDistrict)).toEqual([305, 204, 205, 101]);
    expect(sortDistricts(rows, "district", false).map((d) => d.communityDistrict)).toEqual([101, 204, 205, 305]);
  });

  it("keeps districts with no value at the end either way", () => {
    expect(sortDistricts(rows, "target", true).map((d) => d.communityDistrict)).toEqual([205, 101, 204, 305]);
    expect(sortDistricts(rows, "target", false).map((d) => d.communityDistrict)).toEqual([101, 205, 204, 305]);
    expect(sortDistricts(rows, "target_total", true).map((d) => d.communityDistrict)).toEqual([205, 101, 204, 305]);
  });

  it("reads the target sorts from the address bar", () => {
    expect(parseDistrictSort({ sort: "target_total" })).toEqual({ sort: "target_total", descending: true });
    expect(parseDistrictSort({ sort: "target", dir: "asc" })).toEqual({ sort: "target", descending: false });
  });
});
