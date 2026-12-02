// The one fiscal-year helper for the web app. Nothing else computes fiscal years.
//
// July 1 through June 30 belongs to the fiscal year named for the later calendar year:
// July 1, 2026 is in Fiscal Year 2027 and June 30, 2026 is in Fiscal Year 2026.

/** Fiscal year for an ISO calendar date string such as "2026-07-01" (time part ignored). */
export function fiscalYear(isoDate: string): number;
/** Fiscal year for a Date, judged by its calendar date in New York City. */
export function fiscalYear(date: Date): number;
export function fiscalYear(value: string | Date): number {
  let year: number;
  let month: number;
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (!match) throw new TypeError(`expected an ISO date, got "${value}"`);
    year = Number(match[1]);
    month = Number(match[2]);
  } else {
    if (Number.isNaN(value.getTime())) throw new TypeError("invalid Date");
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "numeric",
    }).formatToParts(value);
    year = Number(parts.find((p) => p.type === "year")!.value);
    month = Number(parts.find((p) => p.type === "month")!.value);
  }
  if (month < 1 || month > 12) throw new TypeError(`invalid month in "${String(value)}"`);
  return month >= 7 ? year + 1 : year;
}
