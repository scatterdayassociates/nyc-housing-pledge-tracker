import { describe, expect, it } from "vitest";
import {
  date,
  dateTime,
  daysBetween,
  duration,
  durationRange,
  countWord,
  fiscalQuarterLabel,
  monthSpan,
  fiscalYearLabel,
  fiscalYearsLabel,
  homes,
  homesWord,
  monthYear,
  percent,
  range,
  yearFraction,
} from "@/lib/format";

describe("format", () => {
  it("formats homes with thousands separators", () => {
    expect(homes(12950)).toBe("12,950");
    expect(homes(118636.6)).toBe("118,637");
    expect(homesWord(1)).toBe("1 home");
    expect(homesWord(13121)).toBe("13,121 homes");
  });

  it("formats ranges in words", () => {
    expect(range(118637, 146655)).toBe("118,637 to 146,655");
    expect(range(5, 5)).toBe("5");
  });

  it("formats a date and time on a twelve-hour clock", () => {
    expect(dateTime("2026-12-16 03:41")).toBe("December 16, 2026, at 3:41 a.m.");
    expect(dateTime("2026-12-16 00:05")).toBe("December 16, 2026, at 12:05 a.m.");
    expect(dateTime("2026-12-16 12:00")).toBe("December 16, 2026, at 12:00 p.m.");
    expect(dateTime("2026-12-16T23:59")).toBe("December 16, 2026, at 11:59 p.m.");
    expect(() => dateTime("2026-12-16")).toThrow();
  });
  it("formats dates without shifting the day", () => {
    expect(date("2026-06-30")).toBe("June 30, 2026");
    expect(date("2026-07-01")).toBe("July 1, 2026");
    expect(monthYear("2014-01-15")).toBe("January 2014");
    expect(() => date("June 30")).toThrow();
  });

  it("spells out fiscal years and percent", () => {
    expect(fiscalYearLabel(2027)).toBe("Fiscal Year 2027");
    expect(fiscalQuarterLabel(2027, 1)).toBe("Fiscal Year 2027, first quarter");
    expect(fiscalQuarterLabel(2027, 4)).toBe("Fiscal Year 2027, fourth quarter");
    expect(monthSpan("2026-07-01", "2026-09-30")).toBe("July to September 2026");
    expect(countWord(5)).toBe("five");
    expect(countWord(12)).toBe("12");
    expect(monthSpan("2026-12-01", "2027-02-28")).toBe("December 2026 to February 2027");
    expect(fiscalYearsLabel(2028, 2030)).toBe("Fiscal Years 2028 to 2030");
    expect(fiscalYearsLabel(2031, 2031)).toBe("Fiscal Year 2031");
    expect(percent(0.25)).toBe("25 percent");
    expect(percent(0.896, 1)).toBe("89.6 percent");
  });

  it("shows short spans in days and long ones in years", () => {
    expect(duration(769)).toBe("769 days");
    expect(duration(1)).toBe("1 day");
    expect(duration(1586)).toBe("4.3 years");
    expect(duration(2007)).toBe("5.5 years");
    expect(durationRange(992, 1073)).toBe("2.7 to 2.9 years");
    expect(durationRange(125, 343)).toBe("125 to 343 days");
  });

  it("counts days and places dates on a year axis", () => {
    expect(daysBetween("2019-06-26", "2022-03-14")).toBe(992);
    expect(yearFraction("2026-01-01")).toBe(2026);
    expect(yearFraction("2026-07-02")).toBeCloseTo(2026.5, 2);
  });
});
