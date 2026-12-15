"use client";

// Homes started since the pledge began, added up year by year: the forecast's range as a band,
// its middle estimate as a line, the yearly targets added up, and the goal.

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { fiscalYearLabel, homes } from "@/lib/format";
import type { FanPoint } from "@/lib/shape";

export function FanChart({
  series,
  goal,
  actual = [],
}: {
  series: FanPoint[];
  goal: number;
  actual?: { fiscalYear: number; cumulative: number }[];
}) {
  const ref = usePlot(
    (width) => {
      if (series.length < 2) return null;
      const narrow = width < 560;
      const first = series[0].fiscalYear;
      const last = series[series.length - 1].fiscalYear;
      const end = series[series.length - 1];
      const ticks = Array.from({ length: last - first + 1 }, (_, i) => first + i).filter(
        (y) => !narrow || (y - first) % 2 === 0,
      );
      const targets = series.filter((p) => p.target != null);
      const top = Math.max(goal, ...series.map((p) => p.high)) * 1.06;
      const pointTitle = (p: FanPoint) =>
        [
          p.fiscalYear === first ? `End of ${fiscalYearLabel(first)}` : `By the end of ${fiscalYearLabel(p.fiscalYear)}`,
          `Range: ${homes(p.low)} to ${homes(p.high)}`,
          `Middle estimate: ${homes(p.middle)}`,
          p.target != null ? `Targets added up: ${homes(p.target)}` : "",
        ]
          .filter(Boolean)
          .join("\n");

      return Plot.plot({
        width,
        height: narrow ? 300 : 360,
        marginLeft: 58,
        marginRight: narrow ? 62 : 74,
        marginTop: 20,
        marginBottom: 30,
        style: { color: "var(--ink-2)" },
        color: { type: "identity" },
        x: { domain: [first, last], ticks, tickFormat: (d: number) => String(d), label: null },
        y: { domain: [0, top], grid: true, label: "Homes started since July 1, 2026", tickFormat: (d: number) => homes(d) },
        marks: [
          Plot.areaY(series, { x: "fiscalYear", y1: "low", y2: "high", fill: "var(--total)", fillOpacity: 0.2 }),
          Plot.line(series, { x: "fiscalYear", y: "middle", stroke: "var(--total)", strokeWidth: 2.5 }),
          Plot.ruleY([goal], { stroke: "var(--ink)", strokeWidth: 1 }),
          Plot.text([goal], { y: (d: number) => d, text: () => `Goal: ${homes(goal)}`, frameAnchor: "left", textAnchor: "start", dx: 4, dy: -7, fill: "var(--ink)", fontFamily: "var(--mono)" }),
          Plot.line(targets, { x: "fiscalYear", y: "target", stroke: "var(--ink-2)", strokeWidth: 1.5, strokeDasharray: "4,3" }),
          Plot.dot(targets.slice(1), { x: "fiscalYear", y: "target", symbol: "diamond2", r: 4, fill: "var(--surface)", stroke: "var(--ink-2)", strokeWidth: 1.5 }),
          Plot.line(actual, { x: "fiscalYear", y: "cumulative", stroke: "var(--accent-ink)", strokeWidth: 2 }),
          Plot.text([end], { x: "fiscalYear", y: "high", text: (d: FanPoint) => homes(d.high), dx: 6, textAnchor: "start", fill: "var(--ink-2)", fontFamily: "var(--mono)" }),
          Plot.text([end], { x: "fiscalYear", y: "middle", text: (d: FanPoint) => homes(d.middle), dx: 6, textAnchor: "start", fill: "var(--ink)", fontWeight: 700, fontFamily: "var(--mono)" }),
          Plot.text([end], { x: "fiscalYear", y: "low", text: (d: FanPoint) => homes(d.low), dx: 6, textAnchor: "start", fill: "var(--ink-2)", fontFamily: "var(--mono)" }),
          Plot.ruleY([0], { stroke: "var(--axis)" }),
          Plot.ruleX(series, Plot.pointerX({ x: "fiscalYear", stroke: "var(--axis)" })),
          Plot.tip(series, Plot.pointerX({ x: "fiscalYear", y: "middle", title: pointTitle })),
        ],
        ariaLabel: "Forecast of homes started since July 1, 2026, if today's pace continues",
      });
    },
    [series, goal, actual],
  );
  return <div ref={ref} className="plot-frame min-h-[300px] w-full sm:min-h-[360px]" />;
}
