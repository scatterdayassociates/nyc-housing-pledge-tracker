// Started, finished and occupied homes on one scale of 0 to the goal. Each layer can only be as
// long as the one above it: a home is started, then finished, then occupied.

import { Definition } from "@/components/Definition";
import { homes } from "@/lib/format";
import type { GlossaryKey } from "@/lib/glossary";
import { channelTitle, type Channel } from "@/lib/labels";

export type Layer = {
  key: GlossaryKey;
  label: string;
  note?: string;
  pieces: { channel: Channel; homes: number; hatched: boolean }[];
};

const SOLID: Record<Channel, string> = { city_financed: "bg-city", required_share: "bg-required" };
const HATCH: Record<Channel, string> = { city_financed: "hatch-city", required_share: "hatch-required" };

export function ProgressLayers({ layers, goal }: { layers: Layer[]; goal: number }) {
  return (
    <div className="flex flex-col gap-4">
      {layers.map((layer) => {
        const total = layer.pieces.reduce((sum, p) => sum + p.homes, 0);
        const description = layer.pieces
          .filter((p) => p.homes > 0)
          .map((p) => `${homes(p.homes)} ${channelTitle(p.channel).toLowerCase()}${p.hatched ? " (estimated or best guess)" : ""}`)
          .join(", ");
        return (
          <div key={layer.key} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="font-semibold">
                <Definition term={layer.key}>{layer.label}</Definition>
                {layer.note && <span className="font-normal text-ink-2"> ({layer.note})</span>}
              </span>
              <span className="tabular-nums">
                <span className="font-semibold">{homes(total)}</span>
                <span className="text-ink-2"> of {homes(goal)}</span>
              </span>
            </div>
            <div
              role="img"
              aria-label={`${layer.label}: ${homes(total)} of ${homes(goal)} homes${description ? `: ${description}` : ""}`}
              className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-grid"
            >
              {layer.pieces
                .filter((p) => p.homes > 0)
                .map((p, i) => (
                  <span
                    key={i}
                    className={p.hatched ? HATCH[p.channel] : SOLID[p.channel]}
                    style={{ width: `${Math.min(100, (p.homes / goal) * 100).toFixed(3)}%` }}
                  />
                ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
