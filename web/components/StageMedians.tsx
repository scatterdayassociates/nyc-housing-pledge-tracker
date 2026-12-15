"use client";

// Median days in each stage against the threshold that flags it: one row per stage, a dot for our
// median and a dark tick for the threshold. A median past its threshold is drawn in the status
// color and labeled with a triangle and words, so it never rests on color alone. The figures sit
// on the stage's name line (below the bar on a phone), never beside a mark they could be read as.

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { homes } from "@/lib/format";

export type StageMedianRow = {
  stage: string;
  label: string;
  median: number | null;
  threshold: number | null;
  isRed: boolean;
  title: string;
};

const ROW = 64;
// Taller on a phone, where the figures go below the row.
const ROW_NARROW = 104;

function figures(r: StageMedianRow): string {
  const median = r.median == null ? "Not measured yet" : `${homes(Math.round(r.median))} days${r.isRed ? " ▲ past its threshold" : ""}`;
  return r.threshold == null ? median : `${median}; threshold ${homes(Math.round(r.threshold))}`;
}

export function StageMedians({ rows, ariaLabel }: { rows: StageMedianRow[]; ariaLabel: string }) {
  const ref = usePlot(
    (width) => {
      if (rows.length === 0) return null;
      const narrow = width < 640;
      const row = narrow ? ROW_NARROW : ROW;
      const top = Math.max(...rows.flatMap((r) => [r.median ?? 0, r.threshold ?? 0])) * 1.04;
      const measured = rows.filter((r) => r.median != null);
      const end = (r: StageMedianRow) => Math.max(r.median ?? 0, r.threshold ?? 0);
      const color = (r: StageMedianRow) => (r.isRed ? "var(--flag)" : "var(--ink)");
      return Plot.plot({
        width,
        height: rows.length * row + 34,
        marginLeft: 8,
        marginRight: 12,
        marginTop: 26,
        marginBottom: 28,
        style: { color: "var(--ink-2)", fontSize: narrow ? "11px" : "12px" },
        x: { domain: [0, top], grid: true, label: null, ticks: narrow ? 3 : 6, tickFormat: (d: number) => homes(d) },
        y: { domain: rows.map((r) => r.label), axis: null, padding: narrow ? 0.62 : 0.55 },
        marks: [
          Plot.ruleY(measured, { y: "label", x1: 0, x2: end, stroke: "var(--grid)", strokeWidth: 1.5 }),
          Plot.tickX(
            rows.filter((r) => r.threshold != null),
            { x: "threshold", y: "label", stroke: "var(--ink)", strokeWidth: 2.5 },
          ),
          Plot.dot(measured, {
            x: "median",
            y: "label",
            r: 7,
            fill: (r: StageMedianRow) => (r.isRed ? "var(--flag)" : "var(--total)"),
            stroke: "var(--surface)",
            strokeWidth: 2,
            title: "title",
            tip: true,
          }),
          Plot.text(rows, {
            x: narrow ? 0 : top,
            y: "label",
            text: figures,
            textAnchor: narrow ? "start" : "end",
            lineAnchor: narrow ? "middle" : "bottom",
            dy: narrow ? 28 : -23,
            fill: color,
            fontFamily: "var(--mono)",
            fontWeight: 700,
            stroke: "var(--surface)", strokeWidth: 4, paintOrder: "stroke",
          }),
          // Stage names above their rows, clear of the tick, with a halo over the grid lines.
          Plot.text(rows, { x: 0, y: "label", text: "label", textAnchor: "start", lineAnchor: "bottom", dy: -23, fill: "var(--ink)", fontWeight: 600, stroke: "var(--surface)", strokeWidth: 4, paintOrder: "stroke" }),
          Plot.ruleX([0], { stroke: "var(--axis)" }),
        ],
        ariaLabel,
      });
    },
    [rows],
  );
  return <div ref={ref} className="plot-frame w-full" style={{ minHeight: rows.length * ROW + 34 }} />;
}
