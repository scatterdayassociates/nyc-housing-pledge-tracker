"use client";

// Homes each fiscal quarter as lines on one value axis: a dot per quarter, a dashed run to a
// quarter the data reach only part of (drawn as an open dot), an optional average of the last four
// quarters, a reference line, the day the pledge began and a marker for a quarter still expected.
// A value far above the rest is drawn at the top, marked as off the scale.

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { homes } from "@/lib/format";

export type LinePoint = { x: number; homes: number | null; partial: boolean; title: string };
export type LineSeries = { key: string; label: string; color: string; points: LinePoint[] };

export function QuarterLines({
  series,
  average,
  reference,
  pledgeX,
  expected,
  ceiling,
  ariaLabel,
}: {
  series: LineSeries[];
  average?: { x: number; homes: number; title: string }[];
  reference?: { value: number; label: string };
  pledgeX: number;
  expected?: { x: number; label: string } | null;
  ceiling?: number | null;
  ariaLabel: string;
}) {
  const ref = usePlot(
    (width) => {
      const all = series.flatMap((s) => s.points);
      if (all.length === 0) return null;
      const narrow = width < 520;
      const xs = [...all.map((p) => p.x), ...(expected ? [expected.x] : [])];
      const first = Math.floor(Math.min(...xs));
      const last = Math.floor(Math.max(...xs));
      const values = all.map((p) => p.homes ?? 0);
      const top = ceiling ?? Math.max(...values, reference?.value ?? 0, 1) * 1.12;
      const clip = (v: number) => (ceiling != null ? Math.min(v, ceiling) : v);
      const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
      const tickYears = years.filter((y) => !narrow || (y - first) % 2 === 0);

      const marks: Plot.Markish[] = [
        Plot.ruleX(years.slice(1), { stroke: "var(--grid)" }),
        Plot.ruleX([pledgeX], { stroke: "var(--ink-2)", strokeDasharray: "3,3" }),
        Plot.text(["Pledge begins"], { x: pledgeX, frameAnchor: "top", dy: -14, textAnchor: "middle", fill: "var(--ink-2)" }),
      ];
      // The reference line is named in the figure's legend, so its label never covers the data.
      if (reference) {
        marks.push(Plot.ruleY([reference.value], { stroke: "var(--ink-2)", strokeDasharray: "1,3", strokeWidth: 1.5, title: () => reference.label, tip: true }));
      }
      for (const s of series) {
        const full = s.points.filter((p) => p.homes != null && !p.partial);
        const partial = s.points.filter((p) => p.homes != null && p.partial);
        const bridges = partial.flatMap((p) => {
          const before = s.points[s.points.indexOf(p) - 1];
          return before && before.homes != null ? [before, p] : [];
        });
        const off = full.filter((p) => ceiling != null && (p.homes ?? 0) > ceiling);
        marks.push(
          Plot.line(full, { x: "x", y: (p: LinePoint) => clip(p.homes!), stroke: s.color, strokeWidth: 2, curve: "linear" }),
          Plot.line(bridges, { x: "x", y: (p: LinePoint) => clip(p.homes!), stroke: s.color, strokeWidth: 2, strokeDasharray: "4,3" }),
          Plot.dot(full, {
            x: "x",
            y: (p: LinePoint) => clip(p.homes!),
            r: 3,
            fill: s.color,
            stroke: "var(--surface)",
            strokeWidth: 1,
            symbol: (p: LinePoint) => (ceiling != null && (p.homes ?? 0) > ceiling ? "triangle" : "circle"),
            title: "title",
            tip: true,
          }),
          Plot.dot(partial, {
            x: "x",
            y: (p: LinePoint) => clip(p.homes!),
            r: 4,
            fill: "var(--surface)",
            stroke: s.color,
            strokeWidth: 2,
            title: "title",
            tip: true,
          }),
          Plot.text(off, {
            x: "x",
            y: () => ceiling!,
            text: (p: LinePoint) => (narrow ? homes(p.homes!) : `${homes(p.homes!)}, off the scale`),
            textAnchor: "start",
            dx: 8,
            dy: 2,
            fill: "var(--ink)",
            fontFamily: "var(--mono)",
          }),
        );
        const end = s.points.findLast((p) => p.homes != null);
        if (end) {
          marks.push(
            Plot.text([end], {
              x: "x",
              y: (p: LinePoint) => clip(p.homes!),
              text: (p: LinePoint) => homes(p.homes!),
              textAnchor: "start",
              dx: 8,
              fill: "var(--ink)",
              fontWeight: 700,
              fontFamily: "var(--mono)",
            }),
          );
        }
      }
      if (average && average.length > 0) {
        marks.push(
          Plot.line(average, { x: "x", y: "homes", stroke: series[0].color, strokeWidth: 1.5, strokeDasharray: "6,4", strokeOpacity: 0.85 }),
          Plot.dot(average, { x: "x", y: "homes", r: 6, fill: "transparent", title: "title", tip: true }),
        );
      }
      if (expected) {
        marks.push(
          Plot.dot([expected], { x: "x", y: () => 0, r: 5, fill: "var(--surface)", stroke: series[0].color, strokeWidth: 2 }),
          Plot.text([expected], { x: () => pledgeX, y: () => 0, text: "label", textAnchor: "end", dx: -6, dy: -12, fill: "var(--ink)" }),
        );
      }
      marks.push(Plot.ruleY([0], { stroke: "var(--axis)" }));

      return Plot.plot({
        width,
        height: narrow ? 260 : 300,
        marginLeft: 52,
        marginRight: 56,
        marginTop: 26,
        marginBottom: 30,
        style: { color: "var(--ink-2)" },
        x: {
          domain: [first, last + 1],
          ticks: tickYears.map((y) => y + 0.5),
          tickFormat: (d: number) => String(Math.floor(d)),
          tickSize: 0,
          label: null,
        },
        y: { domain: [0, top], grid: true, nice: ceiling == null, label: null, tickFormat: (d: number) => homes(d) },
        marks,
        ariaLabel,
      });
    },
    [series, average, reference, pledgeX, expected, ceiling],
  );
  return <div ref={ref} className="plot-frame min-h-[260px] w-full sm:min-h-[300px]" />;
}
