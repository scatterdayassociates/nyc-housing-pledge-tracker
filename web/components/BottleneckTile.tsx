// One stage on the Bottlenecks screen: whether it is flagged, and each of its five measures as a
// sentence beside its threshold. Each measure carries an icon and a word for its status.

import Link from "next/link";
import { Card, Pill } from "@/components/Card";
import { Definition } from "@/components/Definition";
import {
  MEASURE_LABELS,
  MEASURE_STATUS,
  measureBasisText,
  measureThresholdText,
  measureValueText,
  populationText,
  reformStatusText,
  stageStatusText,
  type MeasureKey,
  type Reform,
  type StageFlag,
  type StageMeasure,
} from "@/lib/bottlenecks";
import type { GlossaryKey } from "@/lib/glossary";
import { stageLabel } from "@/lib/labels";

const MEASURE_TERM: Partial<Record<MeasureKey, GlossaryKey>> = {
  flow_ratio: "flow_ratio",
  queue_trend: "queue_trend",
  stalled_share: "stalled_share",
  real_clock_share: "real_clock_share",
};

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function BottleneckTile({ flag, measures, reforms }: { flag: StageFlag; measures: StageMeasure[]; reforms: Reform[] }) {
  const measured = flag.measuredCount >= flag.flagThreshold;
  const titleId = `stage-${flag.stage}-title`;
  return (
    <Card
      as="article"
      id={`stage-${flag.stage}`}
      aria-labelledby={titleId}
      accent={flag.isFlagged ? "flag" : measured ? "brand" : "neutral"}
      className="flex scroll-mt-6 flex-col gap-3 p-4 sm:p-5"
    >
      <header className="flex flex-col gap-2">
        <h3 id={titleId} className="text-base font-bold tracking-tight">
          <Definition term={flag.stage as GlossaryKey}>{stageLabel(flag.stage)}</Definition>
        </h3>
        <div>
          <Pill tone={flag.isFlagged ? "flag" : "neutral"}>
            <span aria-hidden="true" className="mr-1">
              {flag.isFlagged ? MEASURE_STATUS.red.icon : measured ? MEASURE_STATUS.clear.icon : MEASURE_STATUS.not_measured.icon}
            </span>
            {stageStatusText(flag)}
          </Pill>
        </div>
      </header>
      <ul className="flex flex-col divide-y divide-grid text-sm">
        {measures.map((m) => {
          const status = MEASURE_STATUS[m.status];
          const term = MEASURE_TERM[m.measure];
          const threshold = measureThresholdText(m);
          const details = [populationText(m), measureBasisText(m)].filter(Boolean).join(" ");
          return (
            <li key={m.measure} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="font-semibold">{term ? <Definition term={term}>{MEASURE_LABELS[m.measure]}</Definition> : MEASURE_LABELS[m.measure]}</span>
                <span className={`text-xs font-semibold ${m.status === "red" ? "text-flag" : "text-ink-2"}`}>
                  <span aria-hidden="true" className="mr-1">
                    {status.icon}
                  </span>
                  {status.label}
                </span>
              </div>
              <p className="leading-relaxed">{measureValueText(m)}</p>
              {(threshold || details) && (
                <p className="text-xs leading-relaxed text-ink-2">
                  {threshold}
                  {threshold && m.measure === "median_days" && m.sourceUrl && (
                    <>
                      {" "}
                      Source:{" "}
                      <a href={m.sourceUrl} className="underline underline-offset-2">
                        {m.sourceName ?? "the published benchmark"}
                      </a>
                      .
                    </>
                  )}
                  {threshold && details ? " " : ""}
                  {details}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {reforms.length > 0 && (
        <p className="border-t border-grid pt-2.5 text-xs leading-relaxed text-ink-2">
          {reforms.length === 1 ? "Reform for this stage: " : "Reforms for this stage: "}
          {reforms.map((r, i) => (
            <span key={r.reformId}>
              {i > 0 && "; "}
              <Link href={`/reforms#reform-${r.reformId}`} className="underline underline-offset-2">
                {r.name}
              </Link>{" "}
              ({lowerFirst(reformStatusText(r))})
            </span>
          ))}
          .
        </p>
      )}
    </Card>
  );
}
