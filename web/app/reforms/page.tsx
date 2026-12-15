import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardFooter, Pill } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Figure, Key } from "@/components/Figure";
import { ReformChart, type ReformChartRow } from "@/components/ReformChart";
import { SourceLine, SourceNote, type SourceInfo } from "@/components/SourceLine";
import { Tray } from "@/components/Tray";
import { MEASURE_STATUS, MIN_SPANS, REFORM_COVERAGE, reformHasMedian, reformMedianText, reformStatusText, type Reform } from "@/lib/bottlenecks";
import { date, duration, homes } from "@/lib/format";
import type { GlossaryKey } from "@/lib/glossary";
import { stageLabel } from "@/lib/labels";
import { getReforms } from "@/lib/queries";
import { pageTitle } from "@/lib/site";

export const metadata: Metadata = { title: pageTitle("Reform scorecard") };

function days(value: number | null): string {
  return value != null ? `${homes(Math.round(value))} days` : "None stated";
}

function ReformRow({ reform: r, measuredOn }: { reform: Reform; measuredOn: string }) {
  const above = r.status === "above_target";
  const source: SourceInfo = { name: r.source, url: r.sourceUrl };
  return (
    <Card
      as="article"
      id={`reform-${r.reformId}`}
      aria-labelledby={`reform-${r.reformId}-title`}
      accent={above ? "flag" : r.status === "within_target" ? "deep" : "neutral"}
      className="flex scroll-mt-6 flex-col gap-3 p-4 sm:p-5"
    >
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex flex-col gap-1">
          <h3 id={`reform-${r.reformId}-title`} className="text-base font-bold tracking-tight">
            {r.name}
          </h3>
          <p className="text-sm text-ink-2">
            Stage:{" "}
            <Link href={`/bottlenecks#stage-${r.stage}`} className="underline underline-offset-2">
              {stageLabel(r.stage)}
            </Link>
          </p>
        </div>
        <div className="shrink-0">
          <Pill tone={above ? "flag" : r.status === "within_target" ? "brand" : "neutral"}>
            {above && (
              <span aria-hidden="true" className="mr-1">
                {MEASURE_STATUS.red.icon}
              </span>
            )}
            {reformStatusText(r)}
          </Pill>
        </div>
      </header>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <dt className="text-xs text-ink-2">Covers</dt>
          <dd>{REFORM_COVERAGE[r.appliesTo]}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-2">Target</dt>
          <dd>
            {r.targetText}
            {r.targetDays != null && <span className="text-ink-2"> ({days(r.targetDays)})</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-2">Published time today</dt>
          <dd>
            {r.baselineText}
            {r.baselineDays != null && <span className="text-ink-2"> ({days(r.baselineDays)})</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-2">Our latest median</dt>
          <dd>{reformMedianText(r)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-2">Start date</dt>
          <dd>{r.startDate ? date(r.startDate) : "No start date published"}</dd>
        </div>
      </dl>
      {r.note && <p className="text-sm leading-relaxed text-ink-2">{r.note}</p>}
      <CardFooter inset="tile">
        <SourceNote source={source} asOf={`Target as published; our median ${measuredOn}`} />
        <Tray label="Why this start date, and the full source">
          {r.startBasis && <p>{r.startBasis}</p>}
          {r.sinceStartSpans > 0 && r.sinceStartMedianDays != null && (
            <p>
              Since the start: half of {homes(r.sinceStartSpans)} projects or buildings took longer than {duration(r.sinceStartMedianDays)}.
            </p>
          )}
          <SourceLine source={source} asOf={`Target as published. Our median ${measuredOn}.`} />
        </Tray>
      </CardFooter>
    </Card>
  );
}

export default async function ReformsPage() {
  const reforms = await getReforms();
  const first = reforms[0];
  const windowEnd = first ? date(first.windowEnd) : null;
  const runOn = first ? date(first.runAt.slice(0, 10)) : null;
  const measuredOn = windowEnd && runOn ? `over the 12 months to ${windowEnd}, run ${runOn}` : "not yet measured";
  const started = reforms.filter((r) => r.startDate);
  const rows: ReformChartRow[] = reforms.map((r) => {
    const hasMedian = reformHasMedian(r);
    return {
      id: r.reformId,
      label: r.name,
      baseline: r.baselineDays,
      target: r.targetDays,
      median: hasMedian ? r.recentMedianDays : null,
      medianNote: hasMedian ? null : r.status === "not_tracked" ? "not tracked" : r.recentSpans > 0 ? "too few to measure" : "not measured yet",
      title: `${r.name}: published time today ${days(r.baselineDays)}, target ${days(r.targetDays)}, our median ${reformMedianText(r)}`,
    };
  });
  const sources: SourceInfo[] = [...new Map(reforms.map((r) => [r.sourceUrl, { name: r.source, url: r.sourceUrl }])).values()];
  const tracker: SourceInfo = { name: "this tracker's measures, from New York City Open Data" };
  const permittingRow = reforms.find((r) => r.stage === "permitting" && r.baselineDays != null && r.targetDays != null);
  const permitting = permittingRow ? { baseline: permittingRow.baselineDays!, target: permittingRow.targetDays! } : null;
  const asOf = windowEnd && runOn ? `Targets as published; our medians over the 12 months to ${windowEnd}, run ${runOn}.` : "Not yet measured.";

  return (
    <main className="flex flex-col gap-5 lg:gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Reform scorecard</h1>
        <p className="mt-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          {reforms.length > 0
            ? `The city has announced ${reforms.length === 5 ? "five" : homes(reforms.length)} ${reforms.length === 1 ? "change" : "changes"} to make stages faster.`
            : "Changes the city has announced to make stages faster appear here."}{" "}
          Each is listed with its target, the projects it covers, its start date and its source. A <Definition term="reform">reform</Definition> is judged only once it has
          started and at least {MIN_SPANS} projects that entered the stage since then have left it.
          {started.length > 0 && (
            <>
              {" "}
              {started.length === 1 ? "Only one has" : `${homes(started.length)} have`} a published start date:{" "}
              <span className="font-semibold text-ink">
                {started.map((r) => `${r.name}, ${date(r.startDate as string)}`).join("; ")}
              </span>
              .
            </>
          )}
        </p>
      </section>

      {reforms.length === 0 ? (
        <Card className="p-5 text-ink-2 sm:p-6">The reforms have not been scored yet. They appear after the first forecast run.</Card>
      ) : (
        <>
          <Figure
            title="Each reform's target against the published time today"
            intro="The arrow runs from the time the city or researchers publish for the stage today to the reform's target. The blue dot is our median over the last 12 months of data, shown when at least 10 projects stand behind it."
            legend={
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="text-ink-2">
                    ●⟶
                  </span>
                  Published time today, to the target
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block h-3.5 w-[3px] bg-ink" />
                  Target
                </span>
                <Key swatch="bg-total">Our median</Key>
              </span>
            }
            notes={
              <p>
                Our median counts only the projects each reform covers: for the Fast Track review, land use reviews in the 12 Fast Track districts;
                for a reform for publicly financed projects, city-financed ones. Once a reform starts, &quot;within target&quot; or &quot;above
                target&quot; is judged on the projects that entered the stage after its start, not on this 12-month median.
              </p>
            }
            table={{
              columns: ["Reform", "Published time today", "Target", "Our median", "Status"],
              rows: reforms.map((r) => [r.name, days(r.baselineDays), days(r.targetDays), reformMedianText(r), reformStatusText(r)]),
            }}
            source={[...sources, tracker]}
            asOf={asOf}
            asOfShort={asOf}
          >
            <ReformChart rows={rows} ariaLabel="Each reform's target against the published time today and our latest median" />
          </Figure>

          <section aria-labelledby="reforms-title" className="flex flex-col gap-4">
            <h2 id="reforms-title" className="text-lg font-semibold tracking-tight">
              Every reform
            </h2>
            <div className="flex flex-col gap-4">
              {reforms.map((r) => (
                <ReformRow key={r.reformId} reform={r} measuredOn={measuredOn} />
              ))}
            </div>
          </section>
        </>
      )}

      <Card aria-labelledby="how-reforms-are-judged" className="flex flex-col gap-2 p-4 text-sm leading-relaxed sm:p-6">
        <h2 id="how-reforms-are-judged" className="text-base font-semibold">
          How reforms are judged
        </h2>
        <p>
          A start date is shown only when the cited document states one. Until a reform has started and {MIN_SPANS} projects that entered the stage
          after its start have left it, the scorecard reads &quot;no start date published&quot;, &quot;starts&quot; with the date, or &quot;too early
          to judge&quot;. A reform that covers every project in its stage then becomes that stage&apos;s threshold on the{" "}
          <Link href="/bottlenecks">Bottlenecks screen</Link>.
        </p>
        {permitting && (
          <p className="text-ink-2">
            The <Definition term={"permitting" as GlossaryKey}>permitting</Definition> target is the published {homes(permitting.baseline)} days less
            the promised {homes(permitting.baseline - permitting.target)}, so {homes(permitting.target)} days.
          </p>
        )}
      </Card>
    </main>
  );
}
