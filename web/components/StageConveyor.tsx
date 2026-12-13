// The six stages in order, each with its homes, projects, channel split and waiting times.
// Plain HTML: one row of six on a wide screen, stacked on a phone.

import { Definition } from "@/components/Definition";
import { duration, homes } from "@/lib/format";
import type { GlossaryKey } from "@/lib/glossary";
import { channelLabel, stageLabel, STAGE_NOTES } from "@/lib/labels";
import type { PipelineStage } from "@/lib/shape";

const SOLID: Record<string, string> = { city_financed: "bg-city", required_share: "bg-required" };
const HATCH: Record<string, string> = { city_financed: "hatch-city", required_share: "hatch-required" };

function splitText(stage: PipelineStage): string {
  const present = stage.byChannel.filter((c) => c.homes > 0);
  if (present.length === 1) return `all ${channelLabel(present[0].channel)}`;
  return present.map((c) => `${homes(c.homes)} ${channelLabel(c.channel)}`).join(", ");
}

export function StageConveyor({ stages }: { stages: PipelineStage[] }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
      {stages.map((stage, i) => {
        const allEstimated = stage.homes > 0 && stage.estimatedHomes >= stage.homes;
        const someEstimated = stage.estimatedHomes > 0 && !allEstimated;
        return (
          <li key={stage.stage} className="relative flex flex-col gap-2 rounded-lg border border-grid bg-surface p-4">
            <h2 className="flex items-baseline gap-1.5 text-base leading-snug font-semibold">
              <span className="text-ink-2 tabular-nums">{stage.order}</span>
              <Definition term={stage.stage as GlossaryKey}>{stageLabel(stage.stage)}</Definition>
            </h2>
            <p className="text-xs text-ink-2">{STAGE_NOTES[stage.stage]}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {homes(stage.homes)} <span className="text-base font-normal">homes</span>
            </p>
            <p className="-mt-1 text-sm text-ink-2">
              {homes(stage.projects)} {stage.projects === 1 ? "project" : "projects"}
            </p>
            <div
              role="img"
              aria-label={splitText(stage)}
              className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-grid"
            >
              {stage.byChannel
                .filter((c) => c.homes > 0)
                .map((c) => (
                  <span
                    key={c.channel}
                    className={allEstimated ? HATCH[c.channel] : SOLID[c.channel]}
                    style={{ width: `${(c.share * 100).toFixed(2)}%` }}
                  />
                ))}
            </div>
            <p className="text-sm">
              {splitText(stage)}
              {allEstimated && (
                <>
                  , all <Definition term="estimated">estimated</Definition>
                </>
              )}
              {someEstimated && `, ${homes(stage.estimatedHomes)} estimated`}
            </p>
            <dl className="mt-1 flex flex-col gap-1.5 border-t border-grid pt-2 text-sm">
              <div>
                <dt className="text-ink-2">Half have waited more than</dt>
                <dd className="font-medium">{stage.medianDays != null ? `${duration(stage.medianDays)} so far` : "not measured"}</dd>
              </div>
              <div>
                <dt className="text-ink-2">8 in 10 past projects moved on within</dt>
                <dd className="font-medium">{stage.p80Days != null ? duration(stage.p80Days) : "not measured"}</dd>
              </div>
              <div>
                <dt className="text-ink-2">Homes waiting longer than that</dt>
                <dd className="font-medium">{stage.homesPast > 0 ? homes(stage.homesPast) : "none"}</dd>
              </div>
            </dl>
            {i < stages.length - 1 && (
              <span aria-hidden="true" className="absolute -bottom-3 left-1/2 -translate-x-1/2 text-ink-2 sm:hidden">
                ↓
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
