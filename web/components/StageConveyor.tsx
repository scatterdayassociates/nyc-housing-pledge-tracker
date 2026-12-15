// The six stages in order, each with its homes, projects, channel split and waiting times.
// Plain HTML: one row of six on a wide screen, stacked on a phone.

import Link from "next/link";
import { Card } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Tray } from "@/components/Tray";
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

/** `flagged` names the stages flagged on the Bottlenecks screen; each gets a link to its tile there. */
export function StageConveyor({ stages, flagged = [] }: { stages: PipelineStage[]; flagged?: string[] }) {
  return (
    <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
      {stages.map((stage, i) => {
        const allEstimated = stage.homes > 0 && stage.estimatedHomes >= stage.homes;
        const someEstimated = stage.estimatedHomes > 0 && !allEstimated;
        return (
          <Card as="li" key={stage.stage} accent={flagged.includes(stage.stage) ? "flag" : "brand"} className="relative flex flex-col gap-3 p-4">
            <h2 className="flex items-start gap-2 text-sm leading-snug font-semibold">
              <span
                aria-hidden="true"
                className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-xs font-bold text-white tabular-nums"
              >
                {stage.order}
              </span>
              <span className="pt-0.5">
                <span className="sr-only">Stage {stage.order}: </span>
                <Definition term={stage.stage as GlossaryKey}>{stageLabel(stage.stage)}</Definition>
              </span>
            </h2>
            {flagged.includes(stage.stage) && (
              <Link
                href={`/bottlenecks#stage-${stage.stage}`}
                className="inline-flex w-fit items-center rounded-full bg-flag-wash px-2.5 py-0.5 text-xs font-semibold text-flag no-underline ring-1 ring-flag/30 hover:underline"
              >
                <span aria-hidden="true" className="mr-1">
                  ▲
                </span>
                Flagged: see why
              </Link>
            )}
            <div>
              <p className="text-3xl font-bold tracking-tight tabular-nums">
                {homes(stage.homes)} <span className="text-base font-medium text-ink-2">homes</span>
              </p>
              <p className="text-sm text-ink-2">
                {homes(stage.projects)} {stage.projects === 1 ? "project" : "projects"}
                {allEstimated && (
                  <>
                    , all <Definition term="estimated">estimated</Definition>
                  </>
                )}
                {someEstimated && `, ${homes(stage.estimatedHomes)} homes estimated`}
              </p>
            </div>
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
            <dl className="flex flex-col gap-2 text-sm">
              <div>
                <dt className="text-xs text-ink-2">Half have waited more than</dt>
                <dd className="font-semibold">{stage.medianDays != null ? duration(stage.medianDays) : "not measured"}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Homes past the usual wait</dt>
                <dd className="font-semibold">{stage.p80Days == null ? "not measured" : stage.homesPast > 0 ? homes(stage.homesPast) : "none"}</dd>
              </div>
            </dl>
            <div className="mt-auto">
              <Tray>
                <p>{STAGE_NOTES[stage.stage]}.</p>
                <p>Homes by channel: {splitText(stage)}.</p>
                {stage.p80Days != null && (
                  <p>
                    The usual wait: 8 in 10 past projects moved on within {duration(stage.p80Days)}.{" "}
                    {stage.homesPast > 0 ? `${homes(stage.homesPast)} homes have waited longer.` : "No homes have waited longer."}
                  </p>
                )}
              </Tray>
            </div>
            {i < stages.length - 1 && (
              <span aria-hidden="true" className="absolute -bottom-3.5 left-1/2 -translate-x-1/2 text-ink-2 sm:hidden">
                ↓
              </span>
            )}
          </Card>
        );
      })}
    </ol>
  );
}
