// The small timeline in each row of the project list: plain bars on a shared date axis, so fifty
// rows stay light on a phone. Before the start in the channel's light hatch, after it solid.

import type { MiniSegment } from "@/lib/shape";

export function MiniTimeline({ segments, channel, label }: { segments: MiniSegment[]; channel: string | null; label: string }) {
  const solid = channel === "required_share" ? "bg-required" : "bg-city";
  const before = channel === "required_share" ? "hatch-required" : "hatch-city";
  return (
    <div role="img" aria-label={label} className="relative h-2.5 w-full rounded-full bg-grid">
      {segments.map((s, i) => (
        <span
          key={i}
          className={`absolute top-0 h-full ${s.kind === "after_start" ? solid : before} ${s.clipped ? "" : "rounded-l-full"} ${
            i === segments.length - 1 ? "rounded-r-full" : ""
          }`}
          style={{ left: `${(s.left * 100).toFixed(2)}%`, width: `${Math.max(s.width * 100, 0.6).toFixed(2)}%` }}
        />
      ))}
    </div>
  );
}

/** Year labels for the shared axis above the list. */
export function MiniAxis({ start, end, every = 4 }: { start: number; end: number; every?: number }) {
  const years: number[] = [];
  for (let y = start; y <= end; y += every) years.push(y);
  return (
    <div aria-hidden="true" className="relative h-4 w-full text-[11px] text-ink-2 tabular-nums">
      {years.map((y) => (
        <span
          key={y}
          className="absolute -translate-x-1/2 first:translate-x-0"
          style={{ left: `${(((y - start) / (end - start)) * 100).toFixed(2)}%` }}
        >
          {y}
        </span>
      ))}
    </div>
  );
}
