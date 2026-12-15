"use client";

// One small chart in the "activity by step" grid: homes each fiscal quarter as a line, on a value
// axis shared with the other small charts so their heights compare. A quarter the data reach only
// part of is an open dot; a quarter not reached yet is left empty.

import * as Plot from "@observablehq/plot";
import type { LinePoint } from "@/components/QuarterLines";
import { usePlot } from "@/components/usePlot";
import { homes } from "@/lib/format";

export function StepSpark({
  points,
  top,
  pledgeX,
  first,
  last,
  color,
  ariaLabel,
}: {
  points: LinePoint[];
  top: number;
  pledgeX: number;
  first: number;
  last: number;
  color: string;
  ariaLabel: string;
}) {
  const ref = usePlot(
    (width) => {
      if (points.length === 0) return null;
      const full = points.filter((p) => p.homes != null && !p.partial);
      const partial = points.filter((p) => p.homes != null && p.partial);
      const bridges = partial.flatMap((p) => {
        const before = points[points.indexOf(p) - 1];
        return before && before.homes != null ? [before, p] : [];
      });
      const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
      // A value above the shared top is drawn at the top and marked with a triangle.
      const y = (p: LinePoint) => Math.min(p.homes ?? 0, top);
      const off = full.filter((p) => (p.homes ?? 0) > top);
      return Plot.plot({
        width,
        height: 130,
        marginLeft: 44,
        marginRight: 10,
        marginTop: 8,
        marginBottom: 22,
        style: { color: "var(--ink-2)" },
        x: {
          domain: [first, last + 1],
          ticks: [first + 0.5, last + 0.5],
          tickFormat: (d: number) => String(Math.floor(d)),
          tickSize: 0,
          label: null,
        },
        y: { domain: [0, top], ticks: 2, grid: true, nice: false, label: null, tickFormat: (d: number) => homes(d) },
        marks: [
          Plot.ruleX(years.slice(1), { stroke: "var(--grid)" }),
          Plot.ruleX([pledgeX], { stroke: "var(--ink-2)", strokeDasharray: "3,3" }),
          Plot.areaY(full, { x: "x", y, fill: color, fillOpacity: 0.12 }),
          Plot.line(full, { x: "x", y, stroke: color, strokeWidth: 2 }),
          Plot.line(bridges, { x: "x", y, stroke: color, strokeWidth: 2, strokeDasharray: "4,3" }),
          Plot.dot(off, { x: "x", y, r: 4, symbol: "triangle", fill: color }),
          Plot.text(off, { x: "x", y, text: (p: LinePoint) => `${homes(p.homes ?? 0)}, off the scale`, textAnchor: "start", dx: 7, dy: 3, fill: "var(--ink)", fontFamily: "var(--mono)" }),
          Plot.dot(full, { x: "x", y, r: 5, fill: "transparent", title: "title", tip: true }),
          Plot.dot(partial, { x: "x", y, r: 3.5, fill: "var(--surface)", stroke: color, strokeWidth: 2, title: "title", tip: true }),
          Plot.ruleY([0], { stroke: "var(--axis)" }),
        ],
        ariaLabel,
      });
    },
    [points, top, pledgeX, first, last, color],
  );
  return <div ref={ref} className="plot-frame min-h-[130px] w-full" />;
}
