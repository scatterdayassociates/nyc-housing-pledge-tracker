"use client";

// Homes started each fiscal year in each borough: one line per borough, each named at its end.
// Names that would overlap are moved apart, so every line keeps a readable label.

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { homes } from "@/lib/format";
import { dodge } from "@/lib/trends";

export type BoroughSeries = { key: string; name: string; color: string; points: { fiscalYear: number; homes: number; title: string }[] };

const HEIGHT = 320;
const MARGIN_TOP = 16;
const MARGIN_BOTTOM = 30;
/** The width of one character of a 12-pixel monospace label, bold or not. */
const MONO_CHAR = 7.3;

export function BoroughLines({ series, ariaLabel }: { series: BoroughSeries[]; ariaLabel: string }) {
  const ref = usePlot(
    (width) => {
      const all = series.flatMap((s) => s.points);
      if (all.length === 0) return null;
      const narrow = width < 520;
      const years = [...new Set(all.map((p) => p.fiscalYear))].sort((a, b) => a - b);
      const top = Math.max(...all.map((p) => p.homes), 1) * 1.1;
      const inner = HEIGHT - MARGIN_TOP - MARGIN_BOTTOM;
      const toPixel = (v: number) => MARGIN_TOP + (1 - v / top) * inner;
      const toValue = (px: number) => (1 - (px - MARGIN_TOP) / inner) * top;
      const ends = series.map((s) => s.points.at(-1)!);
      const placed = dodge(
        ends.map((p) => toPixel(p.homes)),
        14,
      ).map(toValue);
      // As in the article's charts: the value in monospace, then the name. A monospace figure has a
      // known width, so the name can start right after it.
      const labels = series.map((s, i) => {
        const value = homes(ends[i].homes);
        return { x: ends[i].fiscalYear, y: placed[i], value, name: s.name, nameDx: 10 + value.length * MONO_CHAR + 6 };
      });
      return Plot.plot({
        width,
        height: HEIGHT,
        marginLeft: 52,
        marginRight: narrow ? 92 : 150,
        marginTop: MARGIN_TOP,
        marginBottom: MARGIN_BOTTOM,
        style: { color: "var(--ink-2)" },
        x: {
          domain: [years[0] - 0.2, years.at(-1)! + 0.2],
          ticks: years,
          tickFormat: (d: number) => String(d),
          tickSize: 0,
          label: null,
        },
        y: { domain: [0, top], grid: true, label: null, tickFormat: (d: number) => homes(d) },
        marks: [
          ...series.flatMap((s) => [
            Plot.line(s.points, { x: "fiscalYear", y: "homes", stroke: s.color, strokeWidth: 2 }),
            Plot.dot(s.points, { x: "fiscalYear", y: "homes", r: 3.5, fill: s.color, stroke: "var(--surface)", strokeWidth: 1, title: "title", tip: true }),
          ]),
          ...(narrow
            ? [Plot.text(labels, { x: "x", y: "y", text: "name", textAnchor: "start", dx: 10, fill: "var(--ink)", fontWeight: 600 })]
            : [
                Plot.text(labels, { x: "x", y: "y", text: "value", textAnchor: "start", dx: 10, fill: "var(--ink)", fontWeight: 700, fontFamily: "var(--mono)" }),
                ...labels.map((l) => Plot.text([l], { x: "x", y: "y", text: "name", textAnchor: "start", dx: l.nameDx, fill: "var(--ink)", fontWeight: 600 })),
              ]),
          Plot.ruleY([0], { stroke: "var(--axis)" }),
        ],
        ariaLabel,
      });
    },
    [series],
  );
  return <div ref={ref} className="plot-frame min-h-[320px] w-full" />;
}
