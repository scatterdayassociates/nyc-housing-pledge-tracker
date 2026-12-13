"use client";

// A project's stages as bars on a shared date axis: one block for the whole project (land use and
// pre-development), then one block per building. Estimated spans are hatched; milestones are dots.

import * as Plot from "@observablehq/plot";
import { usePlot } from "@/components/usePlot";
import { date, duration, daysBetween } from "@/lib/format";
import { milestoneLabel, stageLabel } from "@/lib/labels";
import { LANE_STAGES, type SwimGroup, type SwimPoint, type SwimSpan } from "@/lib/shape";

const SHORT_LANE: Record<string, string> = {
  precertification: "Pre-certification",
  land_use_review: "Land use review",
  predevelopment: "Pre-development",
  permitting: "Permitting",
  construction: "Construction",
  lease_up: "Lease-up",
  milestones: "Milestones",
};

function Lanes({ group, domain, channel }: { group: SwimGroup; domain: [string, string]; channel: string }) {
  const lanes = [
    ...LANE_STAGES.filter((stage) => group.spans.some((s) => s.lane === stage)),
    ...(group.points.length ? ["milestones"] : []),
  ];
  const solid = channel === "required_share" ? "var(--required)" : "var(--city)";
  const hatch = channel === "required_share" ? "url(#hatch-required)" : "url(#hatch-city)";
  const ref = usePlot(
    (width) => {
      if (lanes.length === 0) return null;
      const narrow = width < 560;
      const years = Number(domain[1].slice(0, 4)) - Number(domain[0].slice(0, 4));
      const step = narrow ? Math.max(1, Math.ceil(years / 4)) : Math.max(1, Math.ceil(years / 10));
      const spanTitle = (s: SwimSpan) =>
        `${stageLabel(s.lane)}${s.estimated ? " (estimated)" : ""}\n${date(s.start)} to ${s.open ? "today, still under way" : date(s.end)}\n${duration(daysBetween(s.start, s.end))}`;
      const pointTitle = (p: SwimPoint) => `${milestoneLabel(p.item)}${p.estimated ? " (estimated)" : ""}\n${date(p.date)}`;
      return Plot.plot({
        width,
        height: lanes.length * 32 + 36,
        marginLeft: narrow ? 104 : 120,
        marginRight: 14,
        marginTop: 6,
        marginBottom: 28,
        style: { color: "var(--ink-2)" },
        color: { type: "identity" },
        x: {
          type: "utc",
          domain: [new Date(domain[0]), new Date(domain[1])],
          grid: true,
          label: null,
          ticks: `${step} years`,
          tickFormat: (d: Date) => String(d.getUTCFullYear()),
        },
        y: { domain: lanes, tickFormat: (lane: string) => SHORT_LANE[lane] ?? lane, label: null, tickSize: 0, padding: 0.3 },
        marks: [
          Plot.barX(group.spans, {
            y: "lane",
            x1: (s: SwimSpan) => new Date(s.start),
            x2: (s: SwimSpan) => new Date(s.end),
            fill: (s: SwimSpan) => (s.estimated ? hatch : solid),
            title: spanTitle,
            tip: true,
          }),
          Plot.dot(group.points, {
            y: "lane",
            x: (p: SwimPoint) => new Date(p.date),
            r: 4.5,
            fill: (p: SwimPoint) => (p.estimated ? "var(--surface)" : "var(--ink)"),
            stroke: "var(--surface)",
            strokeWidth: 2,
            title: pointTitle,
            tip: true,
          }),
          Plot.dot(
            group.points.filter((p) => p.estimated),
            { y: "lane", x: (p: SwimPoint) => new Date(p.date), r: 4.5, fill: "none", stroke: "var(--ink)", strokeWidth: 1.5 },
          ),
        ],
        ariaLabel: `Timeline of ${lanes.length} lanes`,
      });
    },
    [group, domain, channel],
  );
  return <div ref={ref} className="plot-frame w-full" style={{ minHeight: lanes.length * 32 + 36 }} />;
}

export function Swimlane({
  groups,
  domain,
  channel,
}: {
  groups: (SwimGroup & { title: string })[];
  domain: [string, string];
  channel: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.key} aria-label={group.title}>
          <h3 className="mb-1 text-sm font-semibold">{group.title}</h3>
          <Lanes group={group} domain={domain} channel={channel} />
        </section>
      ))}
    </div>
  );
}
