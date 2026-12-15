import type { Metadata } from "next";
import Link from "next/link";
import { BottleneckTile } from "@/components/BottleneckTile";
import { Card, CardFooter, Pill } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Figure, Key } from "@/components/Figure";
import { SourceLine, SourceNote, sourceInfo, type SourceInfo } from "@/components/SourceLine";
import { StageMedians, type StageMedianRow } from "@/components/StageMedians";
import { Tray } from "@/components/Tray";
import { MEASURE_STATUS } from "@/lib/bottlenecks";
import { date, duration, homes } from "@/lib/format";
import { stageLabel } from "@/lib/labels";
import { getBottlenecks, getReforms, getSources } from "@/lib/queries";
import { pageTitle } from "@/lib/site";

export const metadata: Metadata = { title: pageTitle("Bottlenecks") };

// The datasets the stage spans are built from (pipeline stages).
const SOURCE_KEYS: [string, string][] = [
  ["hpd_production_buildings", "Affordable Housing Production by Building"],
  ["landuse_projects", "Zoning Application Portal projects"],
  ["review_projects", "City Environmental Quality Review projects"],
  ["dob_now_filings", "Department of Buildings job filings"],
  ["lottery_buildings", "Housing Connect lottery buildings"],
];

/** A list in a sentence. Names that contain "and" are kept apart with a comma before the last "and". */
function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  const comma = items.length > 2 || items.some((i) => i.includes(" and ")) ? "," : "";
  return `${items.slice(0, -1).join(", ")}${comma} and ${items.at(-1)}`;
}

export default async function BottlenecksPage() {
  const [{ flags, measures }, reforms, sources] = await Promise.all([getBottlenecks(), getReforms(), getSources()]);
  const first = flags[0];
  const window = first ? `${date(first.windowStart)} to ${date(first.windowEnd)}` : null;
  const runOn = first ? date(first.runAt.slice(0, 10)) : null;
  const flagged = flags.filter((f) => f.isFlagged);
  const medians: StageMedianRow[] = flags.map((f) => {
    const m = measures.find((x) => x.stage === f.stage && x.measure === "median_days");
    const label = stageLabel(f.stage);
    return {
      stage: f.stage,
      label,
      median: m?.value ?? null,
      threshold: m?.threshold ?? null,
      isRed: m?.status === "red",
      title:
        m?.value != null
          ? `${label}: half took longer than ${duration(m.value)}; threshold ${m.threshold != null ? duration(m.threshold) : "none"}`
          : `${label}: not measured yet`,
    };
  });
  const datasets: SourceInfo[] = SOURCE_KEYS.map(([key, fallback]) => sourceInfo(sources, key, fallback));
  const benchmarks = new Map<string, SourceInfo>();
  for (const m of measures) {
    if (m.measure === "median_days" && m.sourceUrl) benchmarks.set(m.sourceUrl, { name: m.sourceName ?? "Published benchmark", url: m.sourceUrl });
  }
  const tracker: SourceInfo = { name: "this tracker's measures, from New York City Open Data" };
  const asOf = window && runOn ? `Measured ${window}; run ${runOn}.` : "Not yet measured.";

  return (
    <main className="flex flex-col gap-5 lg:gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Where projects pile up</h1>
        <p className="mt-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          Each stage gets five measures over the last 12 months of data: how long projects took, whether homes leave as fast as they arrive,
          whether the queue is growing, and how many projects have stalled. A stage is <Definition term="flagged_stage">flagged</Definition> when two
          or more measures are past their thresholds.
          {flagged.length > 0 && (
            <>
              {" "}
              Flagged now: <span className="font-semibold text-ink">{joinAnd(flagged.map((f) => stageLabel(f.stage)))}</span>.
            </>
          )}
        </p>
        {window && (
          <div>
            <Pill tone="brand">Measured {window}</Pill>
          </div>
        )}
      </section>

      {flags.length === 0 ? (
        <Card className="p-5 text-ink-2 sm:p-6">The stages have not been measured yet. Flags appear after the first forecast run.</Card>
      ) : (
        <>
          <Figure
            title="Median time in each stage against its threshold"
            intro={`Half of the projects or buildings that left each stage from ${window} took longer than the dot. A dot past the dark tick is past its threshold, the time the city or researchers have published for that stage.`}
            legend={
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                <Key swatch="bg-total">Our median</Key>
                <Key swatch="bg-flag">
                  Our median, past its threshold <span aria-hidden="true">{MEASURE_STATUS.red.icon}</span>
                </Key>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block h-3.5 w-[3px] bg-ink" />
                  Threshold: the <Definition term="published_benchmark">published benchmark</Definition>
                </span>
              </span>
            }
            notes={
              <p>
                Medians use projects or buildings graded A or B whose stage both began and ended; pre-certification and land use review count every
                project, candidates included, because most recent reviews belong to projects that have not started. Lease-up is not measured until
                30 lottery fills have been observed; every lease-up date so far is estimated.
              </p>
            }
            table={{
              columns: ["Stage", "Our median", "Threshold", "Status"],
              rows: medians.map((r) => [
                r.label,
                r.median != null ? `${homes(Math.round(r.median))} days` : "Not measured",
                r.threshold != null ? `${homes(Math.round(r.threshold))} days` : "None",
                r.median == null ? "Not measured" : r.isRed ? "Past its threshold" : "Within its threshold",
              ]),
            }}
            source={[tracker, ...benchmarks.values()]}
            asOf={asOf}
            asOfShort={asOf}
          >
            <StageMedians rows={medians} ariaLabel={`Median days in each stage against its threshold, ${window}`} />
          </Figure>

          <section aria-labelledby="stages-title" className="flex flex-col gap-4">
            <h2 id="stages-title" className="text-lg font-semibold tracking-tight">
              Every measure, stage by stage
            </h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {flags.map((f) => (
                <BottleneckTile
                  key={f.stage}
                  flag={f}
                  measures={measures.filter((m) => m.stage === f.stage)}
                  reforms={reforms.filter((r) => r.stage === f.stage)}
                />
              ))}
            </div>
          </section>
        </>
      )}

      <Card aria-labelledby="how-flags-work" className="flex flex-col gap-3 p-4 text-sm leading-relaxed sm:p-6">
        <h2 id="how-flags-work" className="text-base font-semibold">
          How flags work
        </h2>
        <p>
          Every measure covers the 12 months to the last day of the housing agency&apos;s production data. A stage is flagged when two or more are
          past their thresholds, so one odd number never flags a stage by itself.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                <th scope="col" className="border-b border-axis px-2 py-1.5 font-semibold">
                  Measure
                </th>
                <th scope="col" className="border-b border-axis px-2 py-1.5 font-semibold">
                  What it means
                </th>
                <th scope="col" className="border-b border-axis px-2 py-1.5 font-semibold">
                  Past its threshold when
                </th>
              </tr>
            </thead>
            <tbody className="align-top">
              <tr className="border-b border-grid">
                <td className="px-2 py-1.5 font-medium">Median time in the stage</td>
                <td className="px-2 py-1.5">Half of the projects that left the stage in the 12 months took longer than this.</td>
                <td className="px-2 py-1.5">
                  Above the published benchmark&apos;s high end. Once a <Link href="/reforms">reform</Link> covering every project in the stage has
                  started and at least 10 projects that entered after its start have left, above the reform&apos;s target instead.
                </td>
              </tr>
              <tr className="border-b border-grid">
                <td className="px-2 py-1.5 font-medium">Flow</td>
                <td className="px-2 py-1.5">
                  Homes leaving the stage for every 100 that entered. Like a bathtub: below 100, it fills faster than it drains.
                </td>
                <td className="px-2 py-1.5">Below 90 for every 100.</td>
              </tr>
              <tr className="border-b border-grid">
                <td className="px-2 py-1.5 font-medium">Queue trend</td>
                <td className="px-2 py-1.5">Homes waiting in the stage now, against six months earlier.</td>
                <td className="px-2 py-1.5">Up more than 15 percent.</td>
              </tr>
              <tr className="border-b border-grid">
                <td className="px-2 py-1.5 font-medium">Stalled projects</td>
                <td className="px-2 py-1.5">
                  Projects waiting longer than 8 in 10 past projects took, with no new public record since they entered.
                </td>
                <td className="px-2 py-1.5">Above 25 percent.</td>
              </tr>
              <tr className="border-b border-grid">
                <td className="px-2 py-1.5 font-medium">Share of the real clock</td>
                <td className="px-2 py-1.5">The stage&apos;s median against the median time from first public record to finished.</td>
                <td className="px-2 py-1.5">Never: context only. Stages overlap, so the shares don&apos;t add up to one.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <Tray label="Why some measures are not measured">
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>
              Many projects enter our data only at their start, after permitting and pre-development have begun, so for those stages we can&apos;t
              see projects arriving. A flow measured there would look like an emptying queue when it isn&apos;t, so those measures show &quot;not
              measured&quot;. Pre-development&apos;s flow, queue and stalled share count rezoning projects only, whose early steps are public;
              construction&apos;s count city-financed buildings, which enter at their start.
            </li>
            <li>Too little data is never past a threshold. A measure needs at least 10 projects behind it, and lease-up needs 30 observed lottery fills.</li>
            <li>
              The thresholds and the 12-month window are settings, kept in one file so they can be tuned in the open. The{" "}
              <Link href="/methodology#benchmarks">Methodology and Sources page</Link> compares our stage times with published ones and explains the
              gaps.
            </li>
          </ul>
        </Tray>
        <CardFooter inset="4">
          <SourceNote source={[tracker, ...datasets]} asOf={asOf} />
          <Tray label="Sources">
            <SourceLine source={[...datasets, ...benchmarks.values()]} asOf={asOf} />
          </Tray>
        </CardFooter>
      </Card>
    </main>
  );
}
