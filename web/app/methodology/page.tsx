import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Card, Pill, type Accent } from "@/components/Card";
import { SourceLine } from "@/components/SourceLine";
import { Tray } from "@/components/Tray";
import { benchmarkVerdict } from "@/lib/bottlenecks";
import { date, duration, fiscalYearLabel, fiscalYearsLabel, homes, monthYear, percent, range } from "@/lib/format";
import { GLOSSARY } from "@/lib/glossary";
import { PLAN, pageTitle, SCHEDULE_CHECKED_ON } from "@/lib/site";
import { channelLabel, confidenceLabel, countsLabel } from "@/lib/labels";
import {
  getBacktestByChannel,
  getBenchmarkComparison,
  getCountingRules,
  getForecast,
  getLatestOfficialFiscalYear,
  getProgress,
  getRamp,
  getReconciliation,
  getSources,
  getStageBenchmark,
  type BenchmarkComparison,
  type ReconciliationRow,
} from "@/lib/queries";
import { addDays, managementReportDeadlines, nextQuarterlyRelease } from "@/lib/shape";

export const metadata: Metadata = { title: pageTitle("Methodology and Sources") };

/** Plain names for the documents the counting rules cite that are not datasets this tracker reads. */
const DOCUMENT_LABELS: Record<string, string> = {
  "https://data.cityofnewyork.us/api/views/hg8x-zxpr/columns.json":
    "New York City Open Data, column definitions for Affordable Housing Production by Building",
  "https://thenyhc.org/2024/07/31/fy2024-nyc-affordable-housing-production-record-production-and-focus-on-deep-income/":
    "New York Housing Conference, Fiscal Year 2024 production summary",
  "https://tracker.thenyhc.org/wp-content/uploads/2024/06/NYHC-Tracker-2024-Web.pdf":
    "New York Housing Conference, Housing Tracker 2024",
  "https://tracker.thenyhc.org/wp-content/uploads/2026/06/NYHC-Tracker-2026_Digital.pdf":
    "New York Housing Conference, Housing Tracker 2026",
  "https://www.housingwire.com/articles/nyc-affordable-housing-200000/":
    "HousingWire, article on the 200,000-home plan",
};

function documentLabel(url: string, names: Map<string, string>): string {
  const known = names.get(url) ?? DOCUMENT_LABELS[url];
  if (known) return known;
  try {
    const { hostname } = new URL(url);
    return `Document at ${hostname.replace(/^www\./, "")}`;
  } catch {
    return "Document";
  }
}

function ruleAccent(counts: string): Accent {
  if (counts === "yes") return "brand";
  if (counts === "no") return "neutral";
  return "plum";
}

/** The three home counts checked against the city's own reports each night. */
const CHECK_LABELS: Record<string, string> = {
  total_affordable_starts: "Homes started, new and preserved",
  new_construction_starts: "New construction homes started",
  total_affordable_completions: "Homes finished, new and preserved",
};

function differenceText(r: ReconciliationRow): string {
  if (r.difference === 0) return "Matches";
  const share = r.differenceShare != null ? ` (${percent(Math.abs(r.differenceShare), 1)})` : "";
  return `${r.difference > 0 ? "More" : "Fewer"} by ${homes(Math.abs(r.difference))}${share}`;
}

/** Each comparison's name, as a reader would ask about it. */
const BENCHMARK_LABELS: Record<string, string> = {
  official_clock_median: "Official clock: started to finished, city-financed",
  real_clock_median: "Real clock: first public record to finished, city-financed",
  precertification_and_environmental_review: "Pre-certification and environmental review",
  predevelopment_and_financing: "Pre-development and financing, city-financed",
  construction_after_permits: "Construction, required share",
  lease_up_median: "Lease-up",
  conception_to_move_in: "First public record to occupied, city-financed",
};

function ourBenchmarkText(b: BenchmarkComparison): string {
  if (b.ourMedianDays == null) return "Not measured yet";
  const p80 = b.ourP80Days != null ? `; 8 in 10 within ${duration(b.ourP80Days)}` : "";
  return `Median ${duration(b.ourMedianDays)} across ${homes(b.ourSpans ?? 0)} projects or buildings${p80}`;
}

/**
 * Why our stage times differ from the published ones. These figures come from one-time checks of
 * the linked records (docs/method-notes.md), so each says when it was measured.
 */
const BENCHMARK_NOTES: Record<string, ReactNode> = {
  real_clock_median: (
    <ul className="flex list-disc flex-col gap-1.5 pl-5">
      <li>
        Most projects have no public record before their building job. Measured December 8, 2026: for 414 of 663 city-financed buildings (62
        percent), no land use application or environmental review is linked, so their real clock starts at the new building job, with a median
        of 3.7 years. It is 6.9 years for the 228 buildings whose first public record is an environmental review, and 11.6 years for the 21 whose
        first record is a land use application.
      </li>
      <li>
        The selections differ. The published figure measures 310 buildings rated as having excellent data quality. If that rating requires an
        early public record, it leans toward projects that went through land use or environmental review, which take longer. We have not
        confirmed how those buildings were selected.
      </li>
      <li>
        Our time window. The production data starts with projects that began in 2014, so our real clocks end by mid-2026; the published range
        reaches 34.7 years, which suggests older projects.
      </li>
      <li>
        Our linking limits. A land use application or environmental review is linked by tax lot only within 12 years before the start, and a new
        building job only within 8 years before.
      </li>
    </ul>
  ),
  precertification_and_environmental_review: (
    <ul className="flex list-disc flex-col gap-1.5 pl-5">
      <li>
        Different starting points. Measured December 8, 2026: 182 of 190 spans begin at the environmental review&apos;s first recorded milestone.
        Work with the Department of City Planning before an application is filed is not in the public data, and the published figure probably
        counts from the start of that work. Land use filing dates are published for only 71 of 3,075 new construction projects.
      </li>
      <li>
        Average against median. The published figure is an average. Our mean was 516 days, with a long tail: 44 of the 190 spans were under 90
        days, and 40 were two years or longer.
      </li>
    </ul>
  ),
  predevelopment_and_financing: (
    <ul className="flex list-disc flex-col gap-1.5 pl-5">
      <li>The published figure starts at the housing agency&apos;s intake of a project, which is not public.</li>
      <li>
        Ours starts at the first public record on the as-of-right path, and at land use approval on the rezoning path. Measured December 8,
        2026: 246 of 341 as-of-right projects begin at the new building job filing, with a median of about 1.4 years.
      </li>
      <li>The published stage overlaps land use review, which we count in the two land use stages instead.</li>
    </ul>
  ),
  official_clock_median: <p>Close to the published figure, which measures 310 buildings rated as having excellent data quality.</p>,
  construction_after_permits: <p>Close to the published average, measured on a 2019 sample; ours counts required-share buildings started since 2014.</p>,
  lease_up_median: (
    <p>
      Not yet comparable. Every occupied date is still estimated as finished plus 210 days, so our lease-up equals the estimate. It switches to
      our own measure once 30 lottery fills have been observed.
    </p>
  ),
  conception_to_move_in: <p>Not yet comparable, for the same reason: every occupied date is still estimated.</p>,
};

/** One missing figure: what it is, why it is missing, and when it should arrive. */
type Arrival = { what: ReactNode; detail?: string; why: ReactNode; when: ReactNode; waiting: boolean };

export default async function MethodologyPage() {
  const [rules, ramp, forecast, sources, progress, construction, officialThrough, checks, comparisons, backtestByChannel] = await Promise.all([
    getCountingRules(),
    getRamp(),
    getForecast(),
    getSources(),
    getProgress(),
    getStageBenchmark("construction"),
    getLatestOfficialFiscalYear(),
    getReconciliation(),
    getBenchmarkComparison(),
    getBacktestByChannel(),
  ]);
  const checksRun = checks[0]?.runAt.slice(0, 10);
  const checkSources = [...new Map(checks.map((c) => [c.sourceUrl, { name: c.report, url: c.sourceUrl }])).values()];
  const comparisonSources = [...new Map(comparisons.map((c) => [c.sourceUrl, { name: c.source, url: c.sourceUrl }])).values()];
  const names = new Map(
    Object.values(sources)
      .filter((s) => s.url)
      .map((s) => [s.url!, s.name]),
  );
  const published = ramp.filter((r) => r.targetKind === "published");
  const interpolated = ramp.filter((r) => r.targetKind === "interpolated");
  const derived = ramp.filter((r) => r.targetKind === "derived");
  const lastPublished = published.at(-1);
  const goal = ramp.at(-1)?.cumulativeTarget ?? 0;
  const flatTotal =
    lastPublished != null
      ? (ramp.find((r) => r.fiscalYear === lastPublished.fiscalYear)?.cumulativeTarget ?? 0) + lastPublished.targetHomes * derived.length
      : null;
  const plan = sources["seed:targets"];
  const end = forecast.rows.at(-1);
  const rulesChecked = rules.map((r) => r.lastChecked).sort().at(-1);

  // Scope and timing.
  const production = sources.hpd_production_buildings;
  const mmr = sources.mayors_management_report;
  const firstPledgeYear = ramp[0]?.fiscalYear ?? (progress ? progress.baselineFiscalYear + 1 : 2027);
  const lastPledgeYear = ramp.at(-1)?.fiscalYear ?? firstPledgeYear + 9;
  const firstDay = progress?.pledgeFirstDay ?? `${firstPledgeYear - 1}-07-01`;
  const lastDay = progress?.pledgeLastDay ?? `${lastPledgeYear}-06-30`;
  const awaiting = progress?.status === "awaiting_data";
  const release = nextQuarterlyRelease(production?.dataThrough, production?.updatedOn);
  const deadlines = managementReportDeadlines(firstPledgeYear);
  const deadlineSource = sources.city_charter_report_deadlines;
  const buildDays = construction?.medianDays ?? null;
  const lastRun = sources.pipeline?.retrievedOn;
  const allArrivals: Arrival[] = [
    {
      waiting: awaiting,
      what: `Homes started since ${date(firstDay)}`,
      detail: "The Scoreboard's headline, progress bars and pledge-year bars",
      why: (
        <>
          The housing agency&apos;s production data covers starts through {production?.dataThrough ? date(production.dataThrough) : "an earlier date"}
          {awaiting ? ", the day before the pledge began" : ""}.
        </>
      ),
      when: release ? (
        <>
          <span className="font-semibold">Expected {date(release.expectedOn)}.</span> The agency publishes this data quarterly and sets no fixed date.
          Its last release, on {date(production!.updatedOn!)}, came {release.lagDays} days after the quarter it covers ended; the next should cover starts
          through {date(release.coversThrough)}, and the date is projected at the same pace. The site updates the night it appears.
        </>
      ) : (
        <span className="font-semibold">With the agency&apos;s next quarterly release.</span>
      ),
    },
    {
      waiting: awaiting,
      what: "Whether the city is behind or ahead of pace",
      why: "Pace compares homes started with the yearly targets up to the last day the data cover, so it needs pledge-year starts.",
      when: <span className="font-semibold">Computed from that same release, the night it arrives.</span>,
    },
    {
      waiting: awaiting,
      what: "Deeply affordable homes, preserved homes and down payment assistance purchases",
      why: "All three come from the same production data.",
      when: <span className="font-semibold">With that same release.</span>,
    },
    {
      waiting: progress?.formerlyHomelessHomes == null,
      what: "Homes for formerly homeless households",
      why: "The project-level open data does not include this count; the Mayor's Management Report publishes it.",
      when: (
        <>
          <span className="font-semibold">Expected by {date(deadlines.preliminary)},</span> the City Charter&apos;s deadline for the Preliminary
          Mayor&apos;s Management Report, the first report to cover part of {fiscalYearLabel(firstPledgeYear)}. The count for the whole year is due by{" "}
          {date(deadlines.full)}, with the full report.
        </>
      ),
    },
    {
      waiting: (officialThrough ?? 0) < firstPledgeYear,
      what: `The official check of ${fiscalYearLabel(firstPledgeYear)} totals`,
      why: "Each year's totals are checked against the Mayor's Management Report before the site refreshes.",
      when: (
        <>
          <span className="font-semibold">Expected by {date(deadlines.full)},</span> the City Charter&apos;s deadline for the full report. Until then, the years before the pledge are checked
          every night{officialThrough ? `, through ${fiscalYearLabel(officialThrough)}` : ""}.
        </>
      ),
    },
    {
      waiting: true,
      what: "Finished homes from the pledge years",
      why:
        buildDays != null && construction
          ? `Homes take time to build: half of past buildings took more than ${duration(buildDays)} from start to finished (${homes(construction.closedSpans)} buildings since 2014).`
          : "Homes take time to build.",
      when:
        buildDays != null ? (
          <>
            <span className="font-semibold">
              From about {monthYear(addDays(firstDay, buildDays))} for homes started in {fiscalYearLabel(firstPledgeYear)}.
            </span>{" "}
            At the past median, that year&apos;s homes would finish between {monthYear(addDays(firstDay, buildDays))} and{" "}
            {monthYear(addDays(`${firstPledgeYear}-06-30`, buildDays))}. Certificates of occupancy are published daily, so each one shows the next night.
          </>
        ) : (
          "Certificates of occupancy are published daily, so each one shows the next night."
        ),
    },
    {
      waiting: true,
      what: "Occupied dates and lease-up waiting times",
      why: "Lottery listings show when every affordable home in a building is filled, but not the date. The tracker dates the change from its nightly snapshots of the lottery data, which is updated monthly.",
      when: (
        <>
          <span className="font-semibold">No fixed date.</span> Until at least 30 lotteries have been seen to fill, occupied dates are estimated as
          finished plus 210 days, the Fiscal Year 2025 median lease-up in the city&apos;s Streamlining Procedures to Expedite Equitable Development
          report (May 2026). The tracker&apos;s own median then replaces the estimate.
        </>
      ),
    },
  ];
  const arrivals = allArrivals.filter((a) => a.waiting);

  return (
    <main className="flex flex-col gap-6 lg:gap-8">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Methodology and Sources</h1>
        <p className="mt-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          What this tracker measures, where each number comes from, how it is calculated, and when the figures still missing are expected.
        </p>
      </section>

      <div className="flex flex-col gap-4">
        <Card aria-labelledby="scope-heading" className="flex flex-col gap-3 p-5 sm:p-6">
          <h2 id="scope-heading" className="text-lg font-semibold tracking-tight">
            What this tracker measures
          </h2>
          <div className="flex flex-col gap-3 leading-relaxed">
            <p>
              The tracker measures New York City&apos;s production of new income-restricted homes against the pledge in {PLAN.name}:{" "}
              {homes(progress?.goalHomes ?? goal)} new affordable homes started from {date(firstDay)} to {date(lastDay)},{" "}
              {fiscalYearLabel(firstPledgeYear)} through {fiscalYearLabel(lastPledgeYear)}. It counts homes, not projects, and a home counts on the
              day it starts: the day its city loan closes and its regulatory agreement is signed or, for homes with no city loan, the day the owner
              gives notice that marketing will begin. Homes come through two channels: city-financed homes, built with a city loan, and
              required-share homes, which a tax incentive or zoning rule requires a private building to include. Every count carries the counting
              rule that produced it and that rule&apos;s confidence, listed below.
            </p>
            <p>
              Some homes sit outside the count. The pledge to preserve {homes(progress?.preservedGoal ?? 200_000)} existing homes is a separate goal,
              shown on its own and never added to new homes. Market-rate homes in mixed-income buildings and public housing conversions do not
              count. Down payment assistance purchases appear in the city&apos;s own figures but add no new home, so the tracker shows them apart.
              Beyond the start, the tracker follows the same homes to finished (the first certificate of occupancy, or the housing agency&apos;s
              completion date if earlier) and to occupied (the day the building&apos;s lottery fills every affordable home). It also follows
              projects that have not started, from their public land use and environmental review records: these feed the pipeline and the
              forecast but never count as started.
            </p>
          </div>
          <SourceLine
            source={plan ? { name: plan.name, url: plan.url } : { name: PLAN.name }}
            asOf="Goals as published in the plan; counting rules as listed below."
          />
        </Card>

        <Card aria-labelledby="sources-heading" className="flex flex-col gap-3 p-5 sm:p-6">
          <h2 id="sources-heading" className="text-lg font-semibold tracking-tight">
            Sources and how we measure
          </h2>
          <div className="flex flex-col gap-3 leading-relaxed">
            <p>
              Every figure comes from public sources, pulled every night. The housing agency&apos;s production data on New York City Open Data, by
              building and by project, gives each home&apos;s start, completion, income band and channel. The Department of Buildings&apos; job
              filings and certificates of occupancy give permits and finish dates; with the Department of City Planning&apos;s Housing Database they
              also give every new building permit in the city, market-rate homes included, which the tracker shows by quarter and borough as a
              sign of where building is headed but never counts toward the pledge. The Department of City Planning&apos;s Zoning Application Portal
              and the city&apos;s environmental review records give a project&apos;s first public trace, and Housing Connect lottery listings show
              lease-up. Three kinds of published documents fill the gaps: {PLAN.shortName} sets the yearly targets, the Mayor&apos;s Management
              Report gives the official totals and the count of homes for formerly homeless households, and the program documents cited under each
              counting rule settle what counts.
            </p>
            <p>
              Records from different agencies rarely share an identifier, so the tracker links them into projects by tax lot, building number and a
              close match on name or address. Links it is unsure of go to a person for review, and each building gets a data quality grade, A to C,
              by how well its records line up. Before the site refreshes, each night&apos;s totals are checked against the newest Mayor&apos;s
              Management Report; a gap of more than 10 percent stops the run, and the site keeps its last checked figures.
            </p>
            <p>
              Waiting times are medians, the middle project, with the 80th percentile, the time 8 in 10 past projects needed, as the usual wait;
              they use buildings graded A or B. Values a source does not give, such as the homes in a project that has not stated them or the day a
              lottery fills, are estimated and always labeled. The forecast plays out the coming years {forecast.runs ? homes(forecast.runs) : "many"}{" "}
              times, drawing how much longer each waiting project waits from past projects that had already waited as long, and adding new projects
              at the recent pace. It shows the middle 8 in 10 outcomes as a range, never a single number, and is checked against the past below.
            </p>
          </div>
          <SourceLine
            source={{ name: "this tracker's pipeline and forecast" }}
            asOf={`${lastRun ? `Last run ${date(lastRun)}` : "Not yet run"}${forecast.runOn ? `; forecast run ${date(forecast.runOn)}` : ""}.`}
          />
        </Card>
      </div>

      <Card id="arrivals" aria-labelledby="arrivals-heading" className="flex scroll-mt-6 flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 id="arrivals-heading" className="text-lg font-semibold tracking-tight">
            When the missing data arrives
          </h2>
          <Pill tone="brand">
            {arrivals.length} figures waiting{production?.dataThrough ? `; data through ${date(production.dataThrough)}` : ""}
          </Pill>
        </div>
        <p className="leading-relaxed text-ink-2">
          Several figures on this site wait for data that has not been published yet, or for homes that have not had time to finish. This is
          when each is expected, from each source&apos;s published schedule or legal deadline.
        </p>
        <div>
          <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.6fr)] gap-6 border-b border-axis pb-2 text-xs font-semibold tracking-wider text-ink-2 uppercase md:grid">
            <span>What is missing</span>
            <span>Why</span>
            <span>When it is expected</span>
          </div>
          <ol className="divide-y divide-grid">
            {arrivals.map((a, i) => (
              <li key={i} className="grid gap-2 py-3.5 text-sm leading-relaxed md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.6fr)] md:gap-6">
                <div>
                  <p className="font-semibold text-ink">{a.what}</p>
                  {a.detail && <p className="text-xs text-ink-2">{a.detail}</p>}
                </div>
                <p className="text-ink-2">
                  <span className="font-medium text-ink md:hidden">Why: </span>
                  {a.why}
                </p>
                <p>
                  <span className="font-medium md:hidden">When: </span>
                  {a.when}
                </p>
              </li>
            ))}
          </ol>
        </div>
        <SourceLine
          source={[
            { name: "dataset pages on New York City Open Data", url: "https://data.cityofnewyork.us" },
            { name: mmr?.name ?? "Mayor's Management Report", url: mmr?.url },
            ...(deadlineSource ? [{ name: deadlineSource.name, url: deadlineSource.url }] : []),
          ]}
          asOf={`Update schedules checked ${date(SCHEDULE_CHECKED_ON)}. Past build times from this tracker's stage measures${lastRun ? `, run ${date(lastRun)}` : ""}.`}
        />
      </Card>

      <section id="rules" aria-labelledby="rules-heading" className="flex scroll-mt-6 flex-col gap-4">
        <h2 id="rules-heading" className="text-xl font-semibold tracking-tight sm:text-2xl">
          Counting rules ({rules.length})
        </h2>
        <ul className="flex flex-col gap-3">
          {rules.map((rule) => (
            <Card as="li" key={rule.ruleId} id={rule.ruleId} accent={ruleAccent(rule.counts)} className="flex scroll-mt-6 flex-col gap-3 p-4 sm:p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <h3 className="font-semibold leading-snug">{rule.program}</h3>
                <p className="flex shrink-0 flex-wrap gap-2">
                  <Pill tone={rule.counts === "yes" ? "brand" : "neutral"}>{countsLabel(rule.counts)}</Pill>
                  <Pill>{confidenceLabel(rule.confidence)}</Pill>
                </p>
              </div>
              <div className="mt-auto">
                <Tray>
                  <p>{rule.basis}</p>
                  <p className="text-xs text-ink-2">
                    {rule.channel !== "unknown" && `Channel: ${channelLabel(rule.channel)}. `}
                    {rule.countsWhen && `Counted from: ${rule.countsWhen.charAt(0).toLowerCase()}${rule.countsWhen.slice(1)}. `}
                    Last checked {date(rule.lastChecked)}.
                  </p>
                  {rule.sources.length > 0 && (
                    <p className="text-xs text-ink-2">
                      Sources:{" "}
                      {rule.sources.map((url, i) => (
                        <span key={url}>
                          {i > 0 && "; "}
                          <a href={url} className="underline underline-offset-2">
                            {documentLabel(url, names)}
                          </a>
                        </span>
                      ))}
                    </p>
                  )}
                </Tray>
              </div>
            </Card>
          ))}
        </ul>
        <SourceLine
          source={{ name: "Counting rules, checked by hand from published program rules" }}
          asOf={rulesChecked ? `Last checked ${date(rulesChecked)}.` : "Not yet checked."}
        />
      </section>


      <div className="flex flex-col gap-4">
        <Card id="totals" aria-labelledby="totals-heading" className="flex scroll-mt-6 flex-col gap-3 p-5 sm:p-6">
          <h2 id="totals-heading" className="text-lg font-semibold tracking-tight">
            How totals are checked
          </h2>
          <p className="leading-relaxed">
            Every night, before the site refreshes, our homes started and finished by fiscal year are compared with the newest official report. A
            difference above 10 percent in total homes started in any of the three most recent complete fiscal years stops the refresh, and the
            site keeps its last checked figures; 3 to 10 percent is flagged for a person to look at. The other rows are shown for comparison.
          </p>
          {checks.length === 0 ? (
            <p className="text-ink-2">No check has run yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-left text-sm tabular-nums">
                <thead>
                  <tr>
                    {["Fiscal year", "Figure", "This tracker", "Official figure", "Difference", "Checked against"].map((c) => (
                      <th key={c} scope="col" className="border-b border-axis px-2 py-1.5 font-semibold whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {checks.map((c) => (
                    <tr key={`${c.indicator}-${c.fiscalYear}`} className="border-b border-grid align-top">
                      <td className="px-2 py-1.5 whitespace-nowrap">{fiscalYearLabel(c.fiscalYear)}</td>
                      <td className="min-w-40 px-2 py-1.5">
                        {CHECK_LABELS[c.indicator] ?? c.indicator}
                        {c.isGate && <span className="block text-xs text-ink-2">Stops the refresh above 10 percent</span>}
                      </td>
                      <td className="px-2 py-1.5 text-right">{homes(c.ours)}</td>
                      <td className="px-2 py-1.5 text-right">{homes(c.official)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{differenceText(c)}</td>
                      <td className="min-w-56 px-2 py-1.5 text-xs text-ink-2">{c.report}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Tray label="Why a figure can differ">
            <p>
              Reports revise past years. Where the newest official figure is an earlier announcement, such as the July 2024 count of new
              construction starts in Fiscal Year 2024, the production data has since been revised, and the newest Mayor&apos;s Management Report
              does not state that year&apos;s figure on its own. Completions in Fiscal Year 2022 differ by a few dozen homes for the same reason.
            </p>
            <p>
              The headline can show no pledge homes yet. Expected by now is always measured at the last day the data cover, never at today&apos;s
              date, so a publishing delay doesn&apos;t show as a shortfall.
            </p>
          </Tray>
          <SourceLine source={checkSources.length > 0 ? checkSources : [{ name: "Mayor's Management Report" }]} asOf={checksRun ? `Checked ${date(checksRun)}.` : "Not yet checked."} />
        </Card>

        <Card id="stage-times" aria-labelledby="stage-times-heading" className="flex scroll-mt-6 flex-col gap-3 p-5 sm:p-6">
          <h2 id="stage-times-heading" className="text-lg font-semibold tracking-tight">
            How stage times are measured
          </h2>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 leading-relaxed">
            <li>
              <span className="font-semibold">Which buildings count.</span> Medians use new construction buildings graded A or B whose stage has
              both a start and an end. Projects that have not started and down payment assistance homes are left out, except in the two land use
              stages, where most recent reviews belong to projects that have not started.
            </li>
            <li>
              <span className="font-semibold">Official clock.</span> From started to finished, for city-financed homes only. For required-share
              homes, the housing agency&apos;s start date is the notice that marketing will begin, which often comes after the building is
              finished.
            </li>
            <li>
              <span className="font-semibold">Real clock.</span> From a project&apos;s first public record to finished. The first public record is
              the earliest dated record linked to the project: a land use application, an environmental review, a new building job, or the housing
              agency&apos;s start date. Only links accepted automatically or by a reviewer count.
            </li>
            <li>
              <span className="font-semibold">Occupied.</span> Estimated as finished plus 210 days, and labeled estimated: the median lease-up in
              Fiscal Year 2025 in the city&apos;s Streamlining Procedures to Expedite Equitable Development report (May 2026). Once 30 lotteries
              have been seen to fill between nightly snapshots, our own median replaces the estimate.
            </li>
          </ul>
          <p className="text-sm leading-relaxed text-ink-2">
            The <Link href="/bottlenecks">Bottlenecks screen</Link> flags the stages where projects pile up, and the{" "}
            <Link href="/reforms">Reform scorecard</Link> follows the changes the city has announced to speed them up.
          </p>
        </Card>

        <Card id="benchmarks" aria-labelledby="benchmarks-heading" className="flex scroll-mt-6 flex-col gap-3 p-5 sm:p-6">
          <h2 id="benchmarks-heading" className="text-lg font-semibold tracking-tight">
            Our stage times against published ones
          </h2>
          <p className="leading-relaxed">
            The city and researchers have published how long some stages take. Our medians for the same stretches are below, with why they
            differ. Our figures cover projects that started since 2014; the 80th percentile is how long 8 in 10 took.
          </p>
          {comparisons.length === 0 ? (
            <p className="text-ink-2">Not measured yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-grid">
              {comparisons.map((c) => (
                <li key={c.measure} className="flex flex-col gap-1.5 py-3 first:pt-0">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                    <h3 className="font-semibold">{BENCHMARK_LABELS[c.measure] ?? c.measure}</h3>
                    <span className="shrink-0 self-start">
                      <Pill>{benchmarkVerdict(c)}</Pill>
                    </span>
                  </div>
                  <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-ink-2">Ours</dt>
                      <dd>{ourBenchmarkText(c)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-2">Published</dt>
                      <dd>
                        {c.valueText.charAt(0).toUpperCase() + c.valueText.slice(1)} (
                        <a href={c.sourceUrl} className="underline underline-offset-2">
                          {c.source}
                        </a>
                        )
                      </dd>
                    </div>
                  </dl>
                  {BENCHMARK_NOTES[c.measure] && (
                    <Tray label="Why they differ">
                      <div className="text-ink-2">{BENCHMARK_NOTES[c.measure]}</div>
                    </Tray>
                  )}
                </li>
              ))}
            </ul>
          )}
          <SourceLine
            source={[{ name: "this tracker's stage measures, from New York City Open Data" }, ...comparisonSources]}
            asOf={`${lastRun ? `Our medians as of the run on ${date(lastRun)}` : "Not yet run"}; published figures as cited.`}
          />
        </Card>
      </div>
      <div className="flex flex-col gap-4">
      <Card aria-labelledby="targets-heading" className="flex flex-col gap-3 p-5 sm:p-6">
        <h2 id="targets-heading" className="text-lg font-semibold tracking-tight">
          How the yearly targets are built
        </h2>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 leading-relaxed">
          {published.length > 0 && (
            <li>Published: {published.map((r) => `${homes(r.targetHomes)} in ${fiscalYearLabel(r.fiscalYear)}`).join(" and ")}.</li>
          )}
          {interpolated.length > 0 && (
            <li>
              Estimated: {fiscalYearsLabel(interpolated[0].fiscalYear, interpolated.at(-1)!.fiscalYear)}, on a straight line between the published
              targets.
            </li>
          )}
          {derived.length > 0 && (
            <li>
              Derived: {fiscalYearsLabel(derived[0].fiscalYear, derived.at(-1)!.fiscalYear)}, {homes(derived[0].targetHomes)} a year, the rest needed
              to reach {homes(goal)}.
              {flatTotal != null && lastPublished && flatTotal < goal && (
                <>
                  {" "}
                  Holding {homes(lastPublished.targetHomes)} a year after {fiscalYearLabel(lastPublished.fiscalYear)} would reach only{" "}
                  {homes(flatTotal)}, which is {homes(goal - flatTotal)} short.
                </>
              )}
            </li>
          )}
        </ul>
        {plan && <SourceLine source={{ name: plan.name, url: plan.url }} asOf="Targets as published in the plan." />}
      </Card>

      <Card id="forecast" aria-labelledby="forecast-heading" className="flex scroll-mt-6 flex-col gap-3 p-5 sm:p-6">
        <h2 id="forecast-heading" className="text-lg font-semibold tracking-tight">
          Forecast and back-test
        </h2>
        <div className="flex flex-col gap-3 leading-relaxed">
          <p>{GLOSSARY.forecast_range.text}</p>
          <p>
            Each simulated decade draws, for every project in the pipeline, how long it waits in its current stage, based on how long similar
            projects waited before, and adds new projects at the pace of recent years. The forecast shown assumes today&apos;s pace continues.
          </p>
          {end && (
            <p>
              Latest result: {range(end.cumulativeP10, end.cumulativeP90)} homes by the end of {fiscalYearLabel(end.fiscalYear)}, middle estimate{" "}
              {homes(end.cumulativeP50)}.
            </p>
          )}
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>
              <span className="font-semibold">City-financed homes come from two places.</span> Projects we can already see, from their first public
              land use application or environmental review tied to the housing agency, and projects we can&apos;t see yet, which appear at the pace
              of the past two years.
            </li>
            <li>
              <span className="font-semibold">How long a visible project still has to wait.</span> Think of a queue at a clinic. If you have already
              waited an hour, the useful question is how much longer people who waited an hour went on to wait, and how many of them gave up. The
              forecast asks exactly that for each stage, from every project that entered it since 2014. A project that has waited longer than
              almost any project that went on to start is unlikely to start.
            </li>
            <li>
              <span className="font-semibold">Required-share homes</span> follow the past two years&apos; pace, sized like recent projects. There is
              no pipeline for them yet, so this part reads &quot;if the past two years&apos; pace continues&quot;.
            </li>
            <li>
              <span className="font-semibold">Good and bad years.</span> Starts swing from year to year. Each simulated year is scaled up or down by
              a swing drawn from the real swings since {fiscalYearLabel(2016)}, so the range is as wide as real years have been, without carrying a
              past trend forward.
            </li>
          </ul>
          <p>{GLOSSARY.back_test.text}</p>
          {backtestByChannel.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-left text-sm tabular-nums">
                <caption className="mb-1 text-left text-sm font-semibold">
                  Back-test: the forecast run as if it were {date(backtestByChannel[0].asOf)}, against what actually started
                </caption>
                <thead>
                  <tr>
                    {["Homes", "Fiscal year", "Actually started", "Forecast range", "Middle estimate", "Inside the range"].map((c) => (
                      <th key={c} scope="col" className="border-b border-axis px-2 py-1.5 font-semibold whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {backtestByChannel.map((b) => (
                    <tr key={`${b.channel}-${b.fiscalYear}`} className="border-b border-grid">
                      <td className="px-2 py-1.5">{b.channel === "all" ? "All" : channelLabel(b.channel).replace(/^./, (c) => c.toUpperCase())}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{fiscalYearLabel(b.fiscalYear)}</td>
                      <td className="px-2 py-1.5 text-right">{b.actualHomes != null ? homes(b.actualHomes) : "Not yet known"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{range(b.p10, b.p90)}</td>
                      <td className="px-2 py-1.5 text-right">{homes(b.p50)}</td>
                      <td className="px-2 py-1.5">{b.isWithinBand == null ? "Not yet known" : b.isWithinBand ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Tray label="Why about half of city-financed homes appear only at their start">
            <p>
              Measured December 10, 2026: of the 69,827 city-financed new construction homes started from {fiscalYearLabel(2014)} to{" "}
              {fiscalYearLabel(2026)} (452 projects), 47.2 percent had a public record tied to the housing agency before they started. The rest are
              counted as appearing at their start:
            </p>
            <ul className="flex list-disc flex-col gap-1.5 pl-5">
              <li>
                36.2 percent (133 projects) had no land use application or environmental review linked at all. 20 of them were missed by our
                matching, because a housing-agency-led review names the project but sits on another lot number; a matching rule now finds such
                reviews and sends them for review by a person. 10 had only records that reviewers rejected. 103 have no record in either source:
                they needed no land use approval, and the share is steady across years, so this is not missing data. Why they have no environmental
                review on record we can&apos;t tell from our sources; the likeliest reason is review outside the city&apos;s database.
              </li>
              <li>
                11.3 percent (39 projects) were visible only through a private developer&apos;s rezoning application flagged for inclusionary
                housing. Nothing public says whether it will lead to required-share homes or a city-financed project until the project starts.
              </li>
              <li>5.3 percent (27 projects) had records led by other agencies, which don&apos;t single out housing agency projects.</li>
            </ul>
            <p>The back-test treats all of these the same way, so it checks this assumption.</p>
          </Tray>
        </div>
        <SourceLine
          source={{ name: "this tracker's forecast" }}
          asOf={forecast.runOn ? `Run ${date(forecast.runOn)}${forecast.asOf ? `, from data through ${date(forecast.asOf)}` : ""}.` : "Not yet run."}
        />
      </Card>
      </div>

      <Card id="definitions" aria-labelledby="definitions-heading" className="flex scroll-mt-6 flex-col gap-4 p-5 sm:p-6">
        <h2 id="definitions-heading" className="text-lg font-semibold tracking-tight">
          Definitions
        </h2>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(GLOSSARY).map(([key, entry]) => (
            <div key={key} id={`term-${key}`} className="scroll-mt-6">
              <dt className="font-semibold">{entry.term}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed">{entry.text}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </main>
  );
}
