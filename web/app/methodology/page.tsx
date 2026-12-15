import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Card, Pill, type Accent } from "@/components/Card";
import { SourceLine } from "@/components/SourceLine";
import { Tray } from "@/components/Tray";
import { date, duration, fiscalYearLabel, fiscalYearsLabel, homes, monthYear, range } from "@/lib/format";
import { GLOSSARY } from "@/lib/glossary";
import { PLAN, pageTitle, SCHEDULE_CHECKED_ON } from "@/lib/site";
import { channelLabel, confidenceLabel, countsLabel } from "@/lib/labels";
import { getBacktest, getCountingRules, getForecast, getLatestOfficialFiscalYear, getProgress, getRamp, getSources, getStageBenchmark } from "@/lib/queries";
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

/** One missing figure: what it is, why it is missing, and when it should arrive. */
type Arrival = { what: ReactNode; detail?: string; why: ReactNode; when: ReactNode; waiting: boolean };

export default async function MethodologyPage() {
  const [rules, ramp, forecast, backtest, sources, progress, construction, officialThrough] = await Promise.all([
    getCountingRules(),
    getRamp(),
    getForecast(),
    getBacktest(),
    getSources(),
    getProgress(),
    getStageBenchmark("construction"),
    getLatestOfficialFiscalYear(),
  ]);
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
          <p>{GLOSSARY.back_test.text}</p>
          {backtest.length > 0 && (
            <p>
              Run on data through {date(backtest[0].asOf)}:{" "}
              {backtest
                .map(
                  (b) =>
                    `${fiscalYearLabel(b.fiscalYear)} range ${range(b.p10, b.p90)}, actual ${b.actualHomes != null ? homes(b.actualHomes) : "not yet known"}${
                      b.isWithinBand ? ", inside the range" : b.isWithinBand === false ? ", outside the range" : ""
                    }`,
                )
                .join("; ")}
              .
            </p>
          )}
          <p className="text-sm text-ink-2">The detailed method notes, with known gaps and comparisons against published figures, join this page with the next set of screens.</p>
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
