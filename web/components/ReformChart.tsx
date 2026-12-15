"use client";

// Each reform on one days axis: an arrow from the published time today to the reform's target,
// and a dot for our latest median where enough projects stand behind it. The figures sit on the
// reform's name line (below the arrow on a phone).

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { homes } from "@/lib/format";

export type ReformChartRow = {
  id: string;
  label: string;
  baseline: number | null;
  target: number | null;
  median: number | null;
  /** A short reason there is no dot, such as "too few to measure". */
  medianNote: string | null;
  title: string;
};

const ROW = 64;
// Taller on a phone: the figures go below the arrow and a long name wraps onto a second line.
const ROW_NARROW = 104;

function figures(r: ReformChartRow): string {
  const parts: string[] = [];
  if (r.baseline != null && r.target != null) parts.push(`${homes(Math.round(r.baseline))} to ${homes(Math.round(r.target))} days`);
  parts.push(r.median != null ? `ours ${homes(Math.round(r.median))} days` : `ours ${r.medianNote ?? "not measured"}`);
  return parts.join("; ");
}

export function ReformChart({ rows, ariaLabel }: { rows: ReformChartRow[]; ariaLabel: string }) {
  const ref = usePlot(
    (width) => {
      if (rows.length === 0) return null;
      const narrow = width < 760;
      const row = narrow ? ROW_NARROW : ROW;
      const top = Math.max(...rows.flatMap((r) => [r.baseline ?? 0, r.target ?? 0, r.median ?? 0])) * 1.04;
      const arrows = rows.filter((r) => r.baseline != null && r.target != null);
      const dots = rows.filter((r) => r.median != null);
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
          Plot.arrow(arrows, {
            x1: "baseline",
            x2: "target",
            y: "label",
            stroke: "var(--ink-2)",
            strokeWidth: 2,
            headLength: 9,
            inset: 3,
          }),
          Plot.dot(arrows, { x: "baseline", y: "label", r: 4, fill: "var(--ink-2)" }),
          Plot.tickX(arrows, { x: "target", y: "label", stroke: "var(--ink)", strokeWidth: 2.5 }),
          Plot.dot(dots, {
            x: "median",
            y: "label",
            r: 7,
            fill: "var(--total)",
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
            fill: "var(--ink)",
            fontFamily: "var(--mono)",
            fontWeight: 700,
            stroke: "var(--surface)", strokeWidth: 4, paintOrder: "stroke",
          }),
          // Reform names above their rows, clear of the tick; on a phone a long name wraps upward.
          Plot.text(rows, {
            x: 0,
            y: "label",
            text: "label",
            textAnchor: "start",
            lineAnchor: "bottom",
            lineWidth: narrow ? ((width - 20) / 11) * 0.9 : Infinity,
            dy: -23,
            fill: "var(--ink)",
            fontWeight: 600,
            stroke: "var(--surface)", strokeWidth: 4, paintOrder: "stroke",
          }),
          Plot.ruleX([0], { stroke: "var(--axis)" }),
        ],
        ariaLabel,
      });
    },
    [rows],
  );
  return <div ref={ref} className="plot-frame w-full" style={{ minHeight: rows.length * ROW + 34 }} />;
}
