// Formatting for everything a person reads. Dates arrive from the database as "YYYY-MM-DD"
// text and are formatted without any time zone conversion, so June 30 stays June 30.

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 12950 -> "12,950". */
export function homes(n: number): string {
  return wholeNumber.format(Math.round(n));
}

/** 1 -> "1 home", 12950 -> "12,950 homes". */
export function homesWord(n: number): string {
  return `${homes(n)} ${Math.round(n) === 1 ? "home" : "homes"}`;
}

/** (9530, 19396) -> "9,530 to 19,396". Equal ends collapse to one number. */
export function range(low: number, high: number): string {
  return Math.round(low) === Math.round(high) ? homes(low) : `${homes(low)} to ${homes(high)}`;
}

function parts(iso: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) throw new TypeError(`expected an ISO date, got "${iso}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** "2026-06-30" -> "June 30, 2026". */
export function date(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/**
 * "2026-12-16 03:41", already in New York time, -> "December 16, 2026, at 3:41 a.m.". Midnight
 * reads 12 a.m. and noon 12 p.m.
 */
export function dateTime(iso: string): string {
  const match = /^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/.exec(iso);
  if (!match) throw new TypeError(`expected an ISO date and time, got "${iso}"`);
  const hour = Number(match[1]);
  const clock = `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? "a.m." : "p.m."}`;
  return `${date(iso)}, at ${clock}`;
}

/** "2026-06-30" -> "June 2026". */
export function monthYear(iso: string): string {
  const [y, m] = parts(iso);
  return `${MONTHS[m - 1]} ${y}`;
}

/** 2027 -> "Fiscal Year 2027". */
export function fiscalYearLabel(fy: number): string {
  return `Fiscal Year ${fy}`;
}

/** (2027, 1) -> "Fiscal Year 2027, first quarter". */
export function fiscalQuarterLabel(fy: number, quarter: 1 | 2 | 3 | 4): string {
  return `Fiscal Year ${fy}, ${["first", "second", "third", "fourth"][quarter - 1]} quarter`;
}

/** ("2026-07-01", "2026-09-30") -> "July to September 2026"; a span across two years names both. */
export function monthSpan(firstIso: string, lastIso: string): string {
  const [y1, m1] = parts(firstIso);
  const [y2, m2] = parts(lastIso);
  return y1 === y2 ? `${MONTHS[m1 - 1]} to ${MONTHS[m2 - 1]} ${y2}` : `${MONTHS[m1 - 1]} ${y1} to ${MONTHS[m2 - 1]} ${y2}`;
}

const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** 5 -> "five"; numbers above ten stay as figures. */
export function countWord(n: number): string {
  return COUNT_WORDS[n] ?? homes(n);
}

/** (2028, 2030) -> "Fiscal Years 2028 to 2030". */
export function fiscalYearsLabel(first: number, last: number): string {
  return first === last ? fiscalYearLabel(first) : `Fiscal Years ${first} to ${last}`;
}

/** 0.25 -> "25 percent". */
export function percent(fraction: number, digits = 0): string {
  const value = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(fraction * 100);
  return `${value} percent`;
}

const YEAR_DAYS = 365.25;

/** Under 1,000 days in days ("769 days"), longer in years to one decimal ("4.3 years"). */
export function duration(days: number): string {
  const d = Math.round(days);
  if (d < 1000) return `${homes(d)} ${d === 1 ? "day" : "days"}`;
  return `${(d / YEAR_DAYS).toFixed(1)} years`;
}

/** A span of durations, in one unit: "2.7 to 2.9 years" or "125 to 343 days". */
export function durationRange(low: number, high: number): string {
  if (Math.round(low) === Math.round(high)) return duration(low);
  if (high < 1000) return `${homes(low)} to ${homes(high)} days`;
  return `${(low / YEAR_DAYS).toFixed(1)} to ${(high / YEAR_DAYS).toFixed(1)} years`;
}

/** Days between two ISO dates (end minus start). */
export function daysBetween(startIso: string, endIso: string): number {
  const [y1, m1, d1] = parts(startIso);
  const [y2, m2, d2] = parts(endIso);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Position of an ISO date as fractional years, for placing it on a time axis. */
export function yearFraction(iso: string): number {
  const [y, m, d] = parts(iso);
  const start = Date.UTC(y, 0, 1);
  const end = Date.UTC(y + 1, 0, 1);
  return y + (Date.UTC(y, m - 1, d) - start) / (end - start);
}
