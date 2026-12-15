"use client";

// Homes started each fiscal year as bars, the yearly targets as diamonds on a dashed line, and the
// pledge's 20,000-a-year average as a reference line.

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { fiscalYearLabel, homes } from "@/lib/format";
import { channelTitle, targetKindLabel } from "@/lib/labels";
import type { RampBar } from "@/lib/shape";

export type RampTarget = { fiscalYear: number; targetHomes: number; targetKind: string };

const FILL: Record<string, string> = {
  before: "var(--before)",
  city_financed: "var(--city)",
  required_share: "var(--required)",
};
const HATCH: Record<string, string> = {
  before: "url(#hatch-before)",
  city_financed: "url(#hatch-city)",
  required_share: "url(#hatch-required)",
};

export function RampChart({
  bars,
  targets,
  firstPledgeYear,
  average,
}: {
  bars: RampBar[];
  targets: RampTarget[];
  firstPledgeYear: number;
  average: number;
}) {
  const ref = usePlot(
    (width) => {
      const years = [...bars.map((b) => b.fiscalYear), ...targets.map((t) => t.fiscalYear)];
      if (years.length === 0) return null;
      const firstYear = Math.min(...years);
      const lastYear = Math.max(...years);
      const narrow = width < 560;
      const marginLeft = 52;
      const marginRight = 12;
      const pxPerYear = (width - marginLeft - marginRight) / (lastYear - firstYear + 1.2);
      const half = Math.min(0.34, 12 / pxPerYear);

      // Stack each year's pieces from the baseline up.
      const stacked: (RampBar & { y1: number; y2: number })[] = [];
      const height = new Map<number, number>();
      for (const bar of bars) {
        const y1 = height.get(bar.fiscalYear) ?? 0;
        stacked.push({ ...bar, y1, y2: y1 + bar.homes });
        height.set(bar.fiscalYear, y1 + bar.homes);
      }
      const top = Math.max(average, ...height.values(), ...targets.map((t) => t.targetHomes)) * 1.12;
      const ticks = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i).filter(
        (y) => !narrow || (y - firstYear) % 2 === 0,
      );
      const barTitle = (b: RampBar) =>
        `${fiscalYearLabel(b.fiscalYear)}\n${homes(b.homes)} homes started` +
        (b.segment === "before" ? "\nBefore the pledge" : `\n${channelTitle(b.segment)}${b.bestGuess ? ", best guess" : ""}`);

      return Plot.plot({
        width,
        height: narrow ? 280 : 340,
        marginLeft,
        marginRight,
        marginTop: 28,
        marginBottom: 30,
        style: { color: "var(--ink-2)" },
        color: { type: "identity" },
        x: { domain: [firstYear - 0.6, lastYear + 0.6], ticks, tickFormat: (d: number) => String(d), label: null, tickSize: 0 },
        y: { domain: [0, top], grid: true, nice: true, label: null, tickFormat: (d: number) => homes(d) },
        marks: [
          Plot.ruleX([firstPledgeYear - 0.5], { stroke: "var(--axis)" }),
          Plot.text(["Before the pledge"], { x: firstPledgeYear - 0.62, frameAnchor: "top", dy: -16, textAnchor: "end", fill: "var(--ink-2)" }),
          Plot.text(["Pledge years"], { x: firstPledgeYear - 0.38, frameAnchor: "top", dy: -16, textAnchor: "start", fill: "var(--ink-2)" }),
          Plot.ruleY([average], { stroke: "var(--ink-2)", strokeWidth: 1 }),
          Plot.text([average], {
            y: (d: number) => d,
            text: () => (narrow ? "20,000 average" : "20,000 a year, the pledge's average"),
            frameAnchor: "left",
            textAnchor: "start",
            dx: 4,
            dy: -7,
            fill: "var(--ink-2)",
            fontFamily: "var(--mono)",
          }),
          Plot.rectY(stacked, {
            x1: (d) => d.fiscalYear - half,
            x2: (d) => d.fiscalYear + half,
            y1: "y1",
            y2: "y2",
            fill: (d) => (d.bestGuess ? HATCH[d.segment] : FILL[d.segment]),
            insetTop: 1,
            title: barTitle,
            tip: true,
          }),
          Plot.line(targets, { x: "fiscalYear", y: "targetHomes", stroke: "var(--brand)", strokeWidth: 1.5, strokeDasharray: "4,3" }),
          Plot.dot(targets, {
            x: "fiscalYear",
            y: "targetHomes",
            symbol: "diamond2",
            r: 5,
            stroke: "var(--brand)",
            strokeWidth: 1.5,
            fill: (d) => (d.targetKind === "published" ? "var(--brand)" : "var(--surface)"),
            title: (d) => `${fiscalYearLabel(d.fiscalYear)}\nTarget: ${homes(d.targetHomes)} homes\n${targetKindLabel(d.targetKind)}`,
            tip: true,
          }),
          Plot.ruleY([0], { stroke: "var(--axis)" }),
        ],
        ariaLabel: "Homes started each fiscal year, and the yearly targets",
      });
    },
    [bars, targets, firstPledgeYear, average],
  );
  return <div ref={ref} className="plot-frame min-h-[280px] w-full sm:min-h-[340px]" />;
}
