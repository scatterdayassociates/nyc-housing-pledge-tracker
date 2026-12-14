import { describe, expect, it } from "vitest";
import { fiscalQuarter, fiscalQuarterDays, fiscalYear } from "./fiscal-year";

describe("fiscalYear", () => {
  it.each([
    ["2026-06-30", 2026],
    ["2026-07-01", 2027],
    ["2027-01-01", 2027],
    ["2036-06-30", 2036],
    ["2036-07-01", 2037],
    ["2025-12-31", 2026],
    ["2026-06-30T23:59:59", 2026],
  ])("%s is in Fiscal Year %i", (date, expected) => {
    expect(fiscalYear(date)).toBe(expected);
  });

  it("judges a Date by its New York calendar date", () => {
    // 2026-07-01 02:00 Coordinated Universal Time is still June 30 in New York.
    expect(fiscalYear(new Date("2026-07-01T02:00:00Z"))).toBe(2026);
    expect(fiscalYear(new Date("2026-07-01T05:00:00Z"))).toBe(2027);
  });

  it("rejects bad input", () => {
    expect(() => fiscalYear("July 1, 2026")).toThrow(TypeError);
    expect(() => fiscalYear("2026-13-01")).toThrow(TypeError);
    expect(() => fiscalYear(new Date("nonsense"))).toThrow(TypeError);
  });
});

describe("fiscalQuarter", () => {
  it.each([
    ["2026-07-01", 2027, 1],
    ["2026-09-30", 2027, 1],
    ["2026-10-01", 2027, 2],
    ["2026-12-31", 2027, 2],
    ["2027-01-01", 2027, 3],
    ["2027-03-31", 2027, 3],
    ["2027-04-01", 2027, 4],
    ["2027-06-30", 2027, 4],
  ])("%s is in Fiscal Year %i, quarter %i", (date, fy, quarter) => {
    expect(fiscalQuarter(date)).toEqual({ fiscalYear: fy, quarter });
  });

  it("gives each quarter's first and last days", () => {
    expect(fiscalQuarterDays(2027, 1)).toEqual({ first: "2026-07-01", last: "2026-09-30" });
    expect(fiscalQuarterDays(2027, 2)).toEqual({ first: "2026-10-01", last: "2026-12-31" });
    expect(fiscalQuarterDays(2027, 3)).toEqual({ first: "2027-01-01", last: "2027-03-31" });
    expect(fiscalQuarterDays(2028, 4)).toEqual({ first: "2028-04-01", last: "2028-06-30" });
  });
});
