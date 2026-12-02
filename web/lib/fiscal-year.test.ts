import { describe, expect, it } from "vitest";
import { fiscalYear } from "./fiscal-year";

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
