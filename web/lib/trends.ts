// Pure helpers for the quarterly charts, the doughnuts and the borough charts. Rows arrive from
// lib/queries.ts; nothing here reads the database or computes a fiscal year (the views do).

export type Quarter = 1 | 2 | 3 | 4;
export type Coverage = "full" | "partial" | "none";

export type QuarterlyActivityRow = {
  fiscalYear: number;
  quarter: Quarter;
  firstDay: string;
  lastDay: string;
  step: string;
  coverage: Coverage;
  homes: number | null;
  units: number | null;
  hasEstimatedHomes: boolean;
  dataThrough: string | null;
};

export type PermitQuarterRow = {
  fiscalYear: number;
  quarter: Quarter;
  firstDay: string;
  lastDay: string;
  borough: number | null;
  jobs: number;
  homes: number;
  coverage: Coverage;
  dataThrough: string | null;
};

export type MixRow = {
  fiscalYear: number;
  dimension: string;
  category: string;
  categoryOrder: number;
  homes: number;
  lowestConfidence: string | null;
};

// ---------------------------------------------------------------- quarterly series

/**
 * Where a quarter sits on a fiscal-year axis. Fiscal Year 2027 spans 2027 to 2028 on the axis,
 * and each quarter's point sits in the middle of its quarter: the first quarter at 2027.125.
 */
export function quarterX(fiscalYear: number, quarter: number): number {
  return fiscalYear + (quarter - 1) / 4 + 0.125;
}

export type QuarterPoint = {
  fiscalYear: number;
  quarter: Quarter;
  firstDay: string;
  lastDay: string;
  x: number;
  homes: number | null;
  units: number | null;
  partial: boolean;
  estimated: boolean;
};

type QuarterInput = {
  fiscalYear: number;
  quarter: Quarter;
  firstDay: string;
  lastDay: string;
  coverage: Coverage;
  homes: number | null;
  units?: number | null;
  jobs?: number;
  hasEstimatedHomes?: boolean;
};

/** One point per quarter from a fiscal year on, in order. Quarters the data don't reach have no homes. */
export function quarterPoints(rows: QuarterInput[], fromFiscalYear: number): QuarterPoint[] {
  return rows
    .filter((r) => r.fiscalYear >= fromFiscalYear)
    .sort((a, b) => a.fiscalYear - b.fiscalYear || a.quarter - b.quarter)
    .map((r) => ({
      fiscalYear: r.fiscalYear,
      quarter: r.quarter,
      firstDay: r.firstDay,
      lastDay: r.lastDay,
      x: quarterX(r.fiscalYear, r.quarter),
      homes: r.coverage === "none" ? null : r.homes,
      units: r.coverage === "none" ? null : (r.units ?? r.jobs ?? null),
      partial: r.coverage === "partial",
      estimated: r.hasEstimatedHomes ?? false,
    }));
}

/** Permit rows added up across boroughs, one row per quarter. */
export function permitTotals(rows: PermitQuarterRow[]): PermitQuarterRow[] {
  const byQuarter = new Map<string, PermitQuarterRow>();
  for (const r of rows) {
    const key = `${r.fiscalYear}-${r.quarter}`;
    const seen = byQuarter.get(key);
    if (seen) {
      seen.jobs += r.jobs;
      seen.homes += r.homes;
    } else {
      byQuarter.set(key, { ...r, borough: null });
    }
  }
  return [...byQuarter.values()];
}

export type AveragePoint = { fiscalYear: number; quarter: Quarter; x: number; homes: number };

/**
 * The average of each run of four quarters, placed at the run's last quarter. A run with a quarter
 * the data don't reach, or reach only part of, has no average.
 */
export function fourQuarterAverage(points: QuarterPoint[]): AveragePoint[] {
  const out: AveragePoint[] = [];
  for (let i = 3; i < points.length; i++) {
    const run = points.slice(i - 3, i + 1);
    if (run.some((p) => p.homes == null || p.partial)) continue;
    const total = run.reduce((sum, p) => sum + (p.homes ?? 0), 0);
    out.push({ fiscalYear: points[i].fiscalYear, quarter: points[i].quarter, x: points[i].x, homes: total / 4 });
  }
  return out;
}

/** The first quarter after the last one with data: where the "expected" marker goes. */
export function firstMissingQuarter(points: QuarterPoint[]): QuarterPoint | null {
  const lastWithData = points.findLastIndex((p) => p.homes != null);
  return points[lastWithData + 1] ?? null;
}

/** The last quarter with data, for a direct label at the line's end. */
export function lastWithData(points: QuarterPoint[]): QuarterPoint | null {
  return points.findLast((p) => p.homes != null) ?? null;
}

/**
 * A ceiling for the value axis that keeps one far-off value from flattening the rest. When the
 * largest value is more than twice the next largest, the axis stops a little above the next
 * one, and the chart draws the largest at the top, marked as off the scale. Otherwise null.
 */
export function clipCeiling(values: (number | null)[]): number | null {
  const sorted = values.filter((v): v is number => v != null && v > 0).sort((a, b) => b - a);
  if (sorted.length < 2 || sorted[0] <= 2 * sorted[1]) return null;
  const target = sorted[1] * 1.15;
  const step = 2 * 10 ** (Math.floor(Math.log10(target)) - 1);
  return Math.ceil(target / step) * step;
}

// ---------------------------------------------------------------- doughnuts and shares

/** Whole-number percent shares that add up to 100, by the largest remainder. Zero values get 0. */
export function wholeShares(values: number[]): number[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) / total) * 100);
  const shares = raw.map(Math.floor);
  let left = 100 - shares.reduce((sum, s) => sum + s, 0);
  const order = raw.map((r, i) => ({ i, rest: r - shares[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    if (values[i] > 0) {
      shares[i] += 1;
      left -= 1;
    }
  }
  return shares;
}

/** 24 -> "24 percent"; a share that rounds to zero but is not empty reads "under 1 percent". */
export function shareText(share: number, value: number): string {
  return value > 0 && share === 0 ? "under 1 percent" : `${share} percent`;
}

export type Arc = { index: number; path: string; fullRing: boolean };

const r2 = (n: number) => Math.round(n * 100) / 100;

function at(radius: number, angle: number): string {
  return `${r2(radius * Math.cos(angle))} ${r2(radius * Math.sin(angle))}`;
}

/**
 * SVG paths for a doughnut's slices around (0, 0), clockwise from the top, with `gap` pixels of
 * surface between neighbors. Empty slices are skipped. A lone slice is a full ring, drawn with the
 * even-odd fill rule.
 */
export function doughnutArcs(values: number[], outer: number, inner: number, gap = 2): Arc[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  const filled = values.map((v, index) => ({ v, index })).filter((s) => s.v > 0);
  if (total <= 0 || filled.length === 0) return [];
  if (filled.length === 1) {
    const ring =
      `M ${outer} 0 A ${outer} ${outer} 0 1 1 ${-outer} 0 A ${outer} ${outer} 0 1 1 ${outer} 0 Z ` +
      `M ${inner} 0 A ${inner} ${inner} 0 1 0 ${-inner} 0 A ${inner} ${inner} 0 1 0 ${inner} 0 Z`;
    return [{ index: filled[0].index, path: ring, fullRing: true }];
  }
  const arcs: Arc[] = [];
  let angle = -Math.PI / 2;
  for (const { v, index } of filled) {
    const sweep = (v / total) * 2 * Math.PI;
    const a0 = angle;
    const a1 = angle + sweep;
    angle = a1;
    const padOuter = Math.min(gap / 2 / outer, sweep / 4);
    const padInner = Math.min(gap / 2 / inner, sweep / 4);
    const largeOuter = sweep - 2 * padOuter > Math.PI ? 1 : 0;
    const largeInner = sweep - 2 * padInner > Math.PI ? 1 : 0;
    const path =
      `M ${at(outer, a0 + padOuter)} A ${outer} ${outer} 0 ${largeOuter} 1 ${at(outer, a1 - padOuter)} ` +
      `L ${at(inner, a1 - padInner)} A ${inner} ${inner} 0 ${largeInner} 0 ${at(inner, a0 + padInner)} Z`;
    arcs.push({ index, path, fullRing: false });
  }
  return arcs;
}

export type MixPart = { category: string; homes: number };

/** One split of homes started, added up over the given fiscal years, in its own order, empty parts left out. */
export function mixParts(rows: MixRow[], dimension: string, years: number[]): MixPart[] {
  const wanted = new Set(years);
  const parts = new Map<string, { homes: number; order: number }>();
  for (const r of rows) {
    if (r.dimension !== dimension || !wanted.has(r.fiscalYear)) continue;
    const seen = parts.get(r.category) ?? { homes: 0, order: r.categoryOrder };
    seen.homes += r.homes;
    parts.set(r.category, seen);
  }
  return [...parts.entries()]
    .filter(([, p]) => p.homes > 0)
    .sort((a, b) => a[1].order - b[1].order)
    .map(([category, p]) => ({ category, homes: p.homes }));
}

/** The fiscal years the homes-mix rows cover, oldest first. */
export function mixYears(rows: MixRow[]): number[] {
  return [...new Set(rows.map((r) => r.fiscalYear))].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- boroughs and districts

export type BoroughLine = { borough: number; points: { fiscalYear: number; homes: number }[] };

/** Homes started each fiscal year in each of the five boroughs, every year present (zero when none). */
export function boroughLines(rows: MixRow[], years: number[]): BoroughLine[] {
  const homes = new Map<string, number>();
  for (const r of rows) {
    if (r.dimension === "borough") homes.set(`${r.category}-${r.fiscalYear}`, r.homes);
  }
  return [1, 2, 3, 4, 5].map((borough) => ({
    borough,
    points: years.map((fiscalYear) => ({ fiscalYear, homes: homes.get(`${borough}-${fiscalYear}`) ?? 0 })),
  }));
}

/** Homes permitted in one fiscal year by borough, five boroughs first (largest first), then any with no borough. */
export function permitsByBorough(rows: PermitQuarterRow[], fiscalYear: number): { borough: number | null; homes: number; jobs: number }[] {
  const totals = new Map<number | null, { homes: number; jobs: number }>();
  for (const r of rows) {
    if (r.fiscalYear !== fiscalYear) continue;
    const seen = totals.get(r.borough) ?? { homes: 0, jobs: 0 };
    seen.homes += r.homes;
    seen.jobs += r.jobs;
    totals.set(r.borough, seen);
  }
  return [...totals.entries()]
    .map(([borough, t]) => ({ borough, ...t }))
    .filter((t) => t.borough != null || t.homes > 0)
    .sort((a, b) => (a.borough == null ? 1 : 0) - (b.borough == null ? 1 : 0) || b.homes - a.homes);
}

/** How few districts hold at least half of all homes, counting the largest first. Null when there are none. */
export function districtsForHalf(homesByDistrict: number[]): number | null {
  const sorted = homesByDistrict.filter((h) => h > 0).sort((a, b) => b - a);
  const total = sorted.reduce((sum, h) => sum + h, 0);
  if (total <= 0) return null;
  let running = 0;
  for (let i = 0; i < sorted.length; i++) {
    running += sorted[i];
    if (running * 2 >= total) return i + 1;
  }
  return sorted.length;
}

/**
 * Moves labels apart so no two sit closer than `gap` pixels, keeping their order and staying as
 * near their marks as it can. Positions are pixels from the top; the result keeps the input order.
 */
export function dodge(positions: number[], gap: number): number[] {
  const order = positions.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p || a.i - b.i);
  const placed = order.map((o) => o.p);
  // Push down any label that overlaps the one above it, then pull each cluster back up so it
  // centers on its marks.
  for (let k = 1; k < placed.length; k++) placed[k] = Math.max(placed[k], placed[k - 1] + gap);
  let start = 0;
  while (start < placed.length) {
    let end = start;
    while (end + 1 < placed.length && placed[end + 1] - placed[end] <= gap + 1e-9) end++;
    const shift = (order.slice(start, end + 1).reduce((s, o) => s + o.p, 0) - placed.slice(start, end + 1).reduce((s, p) => s + p, 0)) / (end - start + 1);
    const floor = start > 0 ? placed[start - 1] + gap : -Infinity;
    const move = Math.max(shift, floor - placed[start]);
    for (let k = start; k <= end; k++) placed[k] += Math.min(0, move);
    start = end + 1;
  }
  const out = new Array<number>(positions.length);
  order.forEach((o, k) => (out[o.i] = placed[k]));
  return out;
}

/** Sorting for the community district table, read from the address bar. */
export const DISTRICT_SORTS = ["district", "since_pledge", "last_five", "construction", "review", "target_total", "target"] as const;
export type DistrictSort = (typeof DISTRICT_SORTS)[number];

export function parseDistrictSort(params: Record<string, string | string[] | undefined>): { sort: DistrictSort; descending: boolean } {
  const raw = Array.isArray(params.sort) ? params.sort[0] : params.sort;
  const sort = (DISTRICT_SORTS as readonly string[]).includes(raw ?? "") ? (raw as DistrictSort) : "last_five";
  const dir = Array.isArray(params.dir) ? params.dir[0] : params.dir;
  const descending = dir === "asc" ? false : dir === "desc" ? true : sort !== "district";
  return { sort, descending };
}

type SortableDistrict = {
  communityDistrict: number;
  startedHomesSincePledge: number;
  startedHomesLastFiveYears: number;
  homesUnderConstruction: number;
  candidateHomesInReview: number;
  targetTotal2030: number | null;
  targetAffordable2030: number | null;
};

const DISTRICT_SORT_VALUE: Record<DistrictSort, (d: SortableDistrict) => number | null> = {
  district: (d) => d.communityDistrict,
  since_pledge: (d) => d.startedHomesSincePledge,
  last_five: (d) => d.startedHomesLastFiveYears,
  construction: (d) => d.homesUnderConstruction,
  review: (d) => d.candidateHomesInReview,
  target_total: (d) => d.targetTotal2030,
  target: (d) => d.targetAffordable2030,
};

/** The district rows in the chosen order; ties and empty values fall back to district number order, empties last. */
export function sortDistricts<T extends SortableDistrict>(rows: T[], sort: DistrictSort, descending: boolean): T[] {
  const value = DISTRICT_SORT_VALUE[sort];
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va == null || vb == null) return va == null && vb == null ? a.communityDistrict - b.communityDistrict : va == null ? 1 : -1;
    const order = descending ? vb - va : va - vb;
    return order || a.communityDistrict - b.communityDistrict;
  });
}
