import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardFooter, Pill } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Expected } from "@/components/Expected";
import { FanChart } from "@/components/FanChart";
import { Figure, Key } from "@/components/Figure";
import { HomesMix } from "@/components/HomesMix";
import { ProgressLayers, type Layer } from "@/components/ProgressLayers";
import { QuarterByQuarter } from "@/components/QuarterByQuarter";
import { RampChart } from "@/components/RampChart";
import { SourceLine, SourceNote, type SourceInfo } from "@/components/SourceLine";
import { SourceTile } from "@/components/SourceTile";
import { Tray } from "@/components/Tray";
import { fiscalQuarter, fiscalQuarterDays } from "@/lib/fiscal-year";
import { date, fiscalQuarterLabel, fiscalYearLabel, fiscalYearsLabel, homes, homesWord, range } from "@/lib/format";
import { confidenceLabel, isBestGuess, targetKindLabel } from "@/lib/labels";
import {
  getBacktest,
  getForecast,
  getHomesMix,
  getPeriodActivity,
  getPermitsByQuarter,
  getPledgeProgressByChannel,
  getProgress,
  getQuarterlyActivity,
  getRamp,
  getSources,
  getYearlyStarts,
  type Progress,
  type Source,
} from "@/lib/queries";
import { addDays, fanSeries, managementReportDeadlines, nextQuarterlyRelease, rampBars, rampTotals } from "@/lib/shape";
import { PLAN, SITE_NAME } from "@/lib/site";
import { permitTotals } from "@/lib/trends";

const AVERAGE = 20_000;

function info(source: Source | undefined, fallback: string): SourceInfo {
  return source ? { name: source.name, publisher: source.publisher, url: source.url } : { name: fallback };
}

function dataAsOf(progress: Progress): string {
  if (!progress.dataThrough) return "Not yet published.";
  return `Data through ${date(progress.dataThrough)}${progress.dataPublishedOn ? `, published ${date(progress.dataPublishedOn)}` : ""}.`;
}

/** One figure in the quarter card: the value first on screen, its label and detail under it. */
function Stat({ value, label, detail, className = "" }: { value: string; label: ReactNode; detail: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-0.5 border-l-2 border-grid pl-3 ${className}`}>
      <dt className="order-2 text-sm font-medium text-ink">{label}</dt>
      <dd className="order-1 text-3xl font-bold tracking-tight tabular-nums">{value}</dd>
      <dd className="order-3 text-xs leading-relaxed text-ink-2">{detail}</dd>
    </div>
  );
}

export default async function ScoreboardPage() {
  const [progress, byChannel, yearly, ramp, forecast, backtest, sources] = await Promise.all([
    getProgress(),
    getPledgeProgressByChannel(),
    getYearlyStarts(),
    getRamp(),
    getForecast(),
    getBacktest(),
    getSources(),
  ]);

  if (!progress) {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold tracking-tight">{SITE_NAME}</h1>
        <p>The data pipeline has not run yet, so there are no figures to show.</p>
      </main>
    );
  }

  // The quarter in focus: the first one the production data does not cover yet.
  const nextDay = progress.dataThrough ? addDays(progress.dataThrough, 1) : progress.pledgeFirstDay;
  const focus = fiscalQuarter(nextDay < progress.pledgeFirstDay ? progress.pledgeFirstDay : nextDay);
  const focusDays = fiscalQuarterDays(focus.fiscalYear, focus.quarter);
  const focusLabel = fiscalQuarterLabel(focus.fiscalYear, focus.quarter);
  const firstPledgeYear = ramp[0]?.fiscalYear ?? progress.baselineFiscalYear + 1;
  const lastPledgeYear = ramp.at(-1)?.fiscalYear ?? firstPledgeYear + 9;
  // The quarterly charts and doughnuts start five fiscal years before the pledge, like the ramp.
  const trendsFrom = firstPledgeYear - 5;
  const [activity, quarterly, permits, mix] = await Promise.all([
    getPeriodActivity(focusDays.first, focusDays.last),
    getQuarterlyActivity(trendsFrom),
    getPermitsByQuarter(trendsFrom),
    getHomesMix(trendsFrom),
  ]);
  const release = nextQuarterlyRelease(progress.dataThrough, progress.dataPublishedOn);
  const focusTarget = ramp.find((r) => r.fiscalYear === focus.fiscalYear);
  const focusForecast = forecast.rows.find((r) => r.fiscalYear === focus.fiscalYear);
  const focusPermits = permitTotals(permits).find((r) => r.fiscalYear === focus.fiscalYear && r.quarter === focus.quarter);

  const production = info(sources.hpd_production_buildings, "Affordable Housing Production by Building");
  const plan = info(sources["seed:targets"], PLAN.name);
  const announcement = info(sources.block_by_block_announcement, "Mayor's Office announcement");
  const awaiting = progress.status === "awaiting_data";
  const asOf = dataAsOf(progress);

  // Progress layers, by channel, on a scale of 0 to the goal.
  const channelRow = (channel: "city_financed" | "required_share") => byChannel.find((r) => r.channel === channel);
  const layers: Layer[] = [
    {
      key: "started",
      label: "Started",
      pieces: (["city_financed", "required_share"] as const).flatMap((channel) => [
        { channel, homes: channelRow(channel)?.startedHighHomes ?? 0, hatched: false },
        { channel, homes: channelRow(channel)?.startedBestGuessHomes ?? 0, hatched: true },
      ]),
    },
    {
      key: "finished",
      label: "Finished",
      pieces: (["city_financed", "required_share"] as const).map((channel) => ({
        channel,
        homes: channelRow(channel)?.finishedHomes ?? 0,
        hatched: false,
      })),
    },
    {
      key: "occupied",
      label: "Occupied",
      note: "partly estimated",
      pieces: (["city_financed", "required_share"] as const).flatMap((channel) => {
        const row = channelRow(channel);
        const estimated = row?.occupiedEstimatedHomes ?? 0;
        return [
          { channel, homes: Math.max(0, (row?.occupiedHomes ?? 0) - estimated), hatched: false },
          { channel, homes: estimated, hatched: true },
        ];
      }),
    },
  ];

  // Ramp chart.
  const bars = rampBars(yearly, firstPledgeYear);
  const totals = rampTotals(bars);
  const targets = ramp.map((r) => ({ fiscalYear: r.fiscalYear, targetHomes: r.targetHomes, targetKind: r.targetKind }));
  const published = ramp.filter((r) => r.targetKind === "published");
  const interpolated = ramp.filter((r) => r.targetKind === "interpolated");
  const derived = ramp.filter((r) => r.targetKind === "derived");
  const rampYears = [...new Set([...bars.map((b) => b.fiscalYear), ...ramp.map((r) => r.fiscalYear)])].sort((a, b) => a - b);
  const beforeTotals = bars.filter((b) => b.segment === "before");

  // Fan chart.
  const series = fanSeries(
    forecast.rows,
    ramp.map((r) => ({ fiscalYear: r.fiscalYear, cumulativeTarget: r.cumulativeTarget })),
  );
  const end = series.at(-1);
  const actual = ramp
    .filter((r) => r.dataCoverage !== "none" && r.cumulativeStarted != null)
    .map((r) => ({ fiscalYear: r.fiscalYear, cumulative: r.cumulativeStarted! }));
  const forecastSource: SourceInfo = { name: "this tracker's forecast", url: "/methodology#forecast" };

  const asOfShort = progress.dataThrough ? `Data through ${date(progress.dataThrough)}` : "Not yet published";
  const lottery = info(sources.lottery_buildings, "Housing Connect advertised lotteries");
  const homelessAsOf = progress.formerlyHomelessLatestFiscalYear
    ? `Latest figures cover ${fiscalYearLabel(progress.formerlyHomelessLatestFiscalYear)}`
    : "Not yet reported";
  const city = progress.baselineCityCountHomes;
  const baseline = progress.baselineStartedHomes;

  // Sources for the quarter card, and the oldest retrieval among them.
  const activitySources = [
    info(sources.dob_now_certificates, "Department of Buildings certificates of occupancy"),
    lottery,
    info(sources.landuse_projects, "Zoning Application Portal projects"),
    info(sources.review_projects, "City Environmental Quality Review projects"),
    ...(focusPermits ? [info(sources.dob_now_filings, "Department of Buildings job filings")] : []),
  ];
  const retrieved = ["dob_now_certificates", "lottery_buildings", "landuse_projects", "review_projects", ...(focusPermits ? ["dob_now_filings"] : [])]
    .map((key) => sources[key]?.retrievedOn)
    .filter((d): d is string => Boolean(d))
    .sort()[0];
  const quarterOver = retrieved != null && retrieved > focusDays.last;
  const deadlineSource = sources.city_charter_report_deadlines;

  // When the production data's next release is expected, and why that date.
  const releaseWhy = release ? (
    <>
      The housing agency&apos;s next quarterly release should cover starts through {date(release.coversThrough)}. The date is projected from its last
      release, which came {release.lagDays} days after the quarter it covers ended; the agency sets no fixed date.
    </>
  ) : (
    "The housing agency publishes this data quarterly."
  );

  return (
    <main className="flex flex-col gap-5 lg:gap-6">
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold tracking-wider text-brand uppercase">Scoreboard</p>
          <Pill tone="brand">{asOfShort}</Pill>
        </div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{SITE_NAME}</h1>
        <div className="mt-2 flex flex-col gap-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          <p>
            New York City Mayor {PLAN.mayor}&apos;s housing plan, <span className="font-medium text-ink">{PLAN.name}</span> (often called simply{" "}
            {PLAN.shortName}), was announced on {date(PLAN.announcedOn)}. It pledges to build {homes(progress.goalHomes)} new affordable homes and preserve
            another {homes(progress.preservedGoal ?? progress.goalHomes)} over {PLAN.years} years, backed by a proposed {PLAN.capitalYears} capital
            investment of {PLAN.capital} in housing.
          </p>
          <p className="text-sm sm:text-base">
            This tracker follows the new homes, counted as they start from {date(progress.pledgeFirstDay)} to {date(progress.pledgeLastDay)} (
            {fiscalYearLabel(firstPledgeYear)} through {fiscalYearLabel(lastPledgeYear)}). Read the{" "}
            <a href={announcement.url ?? PLAN.announcementUrl} className="font-medium underline underline-offset-2">
              Mayor&apos;s Office announcement
            </a>{" "}
            of {date(PLAN.announcedOn)}.
          </p>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Headline */}
        <section
          aria-labelledby="headline"
          className="flex flex-col gap-3 rounded-lg border-l-4 bg-brand p-5 text-white shadow-md sm:p-7"
          style={{ borderLeftColor: "var(--city)" }}
        >
          {awaiting ? (
            <>
              <div className="flex flex-col gap-1">
                <h2 id="headline" className="text-xs font-semibold tracking-wider text-white/70 uppercase">
                  {focusLabel}
                </h2>
                <p className="text-sm text-white/70">
                  {date(focusDays.first)} to {date(focusDays.last)}
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <p className="text-base text-white/90 sm:text-lg">
                  Homes <Definition term="started">started</Definition> this quarter{release ? ": data expected" : ""}
                </p>
                <p className="text-4xl font-bold tracking-tight sm:text-5xl">{release ? date(release.expectedOn) : "Not yet published"}</p>
                <p className="text-base leading-relaxed text-white/90">
                  Not yet published. The housing agency&apos;s production data runs through{" "}
                  {progress.dataThrough ? date(progress.dataThrough) : "an earlier date"}, before the pledge began.
                </p>
              </div>
              {(focusTarget || focusForecast) && (
                <dl className="grid gap-4 border-t border-white/15 pt-4 sm:grid-cols-2">
                  {focusTarget && (
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-xs font-semibold tracking-wider text-white/70 uppercase">{fiscalYearLabel(focus.fiscalYear)} target</dt>
                      <dd className="text-2xl font-bold tabular-nums">
                        {homes(focusTarget.targetHomes)} <span className="text-base font-semibold">homes</span>
                      </dd>
                      <dd className="text-xs text-white/70">{targetKindLabel(focusTarget.targetKind)}</dd>
                    </div>
                  )}
                  {focusForecast && (
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-xs font-semibold tracking-wider text-white/70 uppercase">
                        {fiscalYearLabel(focus.fiscalYear)} <Definition term="forecast_range">forecast</Definition>
                      </dt>
                      <dd className="text-2xl font-bold tabular-nums">
                        {range(focusForecast.p10, focusForecast.p90)} <span className="text-base font-semibold">homes</span>
                      </dd>
                      <dd className="text-xs text-white/70">8 in 10 simulated outcomes; middle estimate {homes(focusForecast.p50)}</dd>
                    </div>
                  )}
                </dl>
              )}
              <div className="mt-auto flex flex-col gap-2 pt-1">
                <SourceNote
                  source={[production, plan, forecastSource]}
                  asOf={`${asOfShort}${forecast.runOn ? `; forecast run ${date(forecast.runOn)}` : ""}`}
                  tone="dark"
                />
                <Tray tone="dark">
                  <Expected on={release?.expectedOn} tone="dark">
                    {releaseWhy}
                  </Expected>
                  <p>
                    The pledge began {date(progress.pledgeFirstDay)}. A home counts toward it on the day it starts, and the housing agency&apos;s
                    production data is the only public record of start dates.
                  </p>
                  {baseline != null && (
                    <p>
                      For comparison, {fiscalYearLabel(progress.baselineFiscalYear)}, the year before the pledge: {homesWord(baseline)} started,
                      counted the way this tracker counts.
                      {city != null && city > baseline && (
                        <>
                          {" "}
                          The city&apos;s own count, {homes(city)}, adds {homes(city - baseline)}{" "}
                          <Definition term="down_payment_assistance">down payment assistance</Definition> purchases, which add no new home.
                        </>
                      )}
                    </p>
                  )}
                  <SourceLine source={[production, plan, forecastSource]} asOf={asOf} tone="dark" />
                </Tray>
              </div>
            </>
          ) : (
            <>
              <h2 id="headline" className="text-xs font-semibold tracking-wider text-white/70 uppercase">
                Progress so far
              </h2>
              <p className="text-5xl font-bold tracking-tight tabular-nums sm:text-6xl">
                {homes(progress.startedHomes)} <span className="text-2xl font-semibold sm:text-3xl">homes</span>
              </p>
              <p className="text-base leading-relaxed text-white/90 sm:text-lg">
                <Definition term="started">started</Definition> since {date(progress.pledgeFirstDay)}.
              </p>
              {progress.gapHomes != null && (
                <p className="text-xl font-semibold">
                  {progress.gapHomes < 0
                    ? `Behind pace by ${homesWord(-progress.gapHomes)}`
                    : progress.gapHomes > 0
                      ? `Ahead of pace by ${homesWord(progress.gapHomes)}`
                      : "On pace"}
                </p>
              )}
              {isBestGuess(progress.lowestConfidence) && (
                <p>
                  <Pill tone="dark">
                    <Definition term="best_guess">Best guess</Definition>: part of this count rests on a rule below high confidence
                  </Pill>
                </p>
              )}
              <div className="mt-auto flex flex-col gap-2 pt-2">
                <SourceNote source={production} asOf={asOfShort} tone="dark" />
                <Tray tone="dark">
                  {progress.expectedToDate != null && progress.dataThrough && (
                    <p>
                      <Definition term="expected_to_date">Expected by</Definition> {date(progress.dataThrough)}: {homes(progress.expectedToDate)}.
                    </p>
                  )}
                  {isBestGuess(progress.lowestConfidence) && (
                    <p>
                      {homes(progress.startedBestGuessHomes)} of these homes come from programs the city has not plainly said it counts. The lowest
                      rule behind them has {confidenceLabel(progress.lowestConfidence).toLowerCase()}.{" "}
                      <Link href="/methodology#rules" className="text-white underline underline-offset-2">
                        Read the rules
                      </Link>
                    </p>
                  )}
                  <SourceLine source={production} asOf={asOf} tone="dark" />
                </Tray>
              </div>
            </>
          )}
        </section>

        {/* What the daily and monthly records show for the quarter */}
        <Card accent="brand" aria-labelledby="quarter-activity" className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex flex-col gap-1">
            <h2 id="quarter-activity" className="text-lg font-semibold tracking-tight">
              What city records show for the quarter{quarterOver ? "" : " so far"}
            </h2>
            <p className="text-sm leading-relaxed text-ink-2">
              {date(focusDays.first)} to {date(focusDays.last)}, from building, lottery and land use records the city publishes daily or monthly.
              None of these is a start, so none counts toward the {homes(progress.goalHomes)}.
            </p>
          </div>
          <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <Stat
              value={homes(activity.finishedHomes)}
              label={
                <>
                  homes <Definition term="finished">finished</Definition>
                </>
              }
              detail={`${homes(activity.finishedBuildings)} buildings received their first certificate of occupancy`}
            />
            <Stat
              value={homes(activity.lotteryHomes)}
              label="homes opened for lottery applications"
              detail={`${homes(activity.lotteryBuildings)} buildings listed on Housing Connect`}
            />
            <Stat
              value={homes(activity.approvedHomes)}
              label="homes approved in land use review"
              detail={
                <>
                  {homes(activity.approvedProjects)} projects not yet started
                  {activity.approvedEstimated && (
                    <>
                      ; includes <Definition term="estimated">estimated</Definition> homes
                    </>
                  )}
                </>
              }
            />
            <Stat
              value={homes(activity.newHomes)}
              label="homes in projects seen for the first time"
              detail={
                <>
                  {homes(activity.newProjects)} projects with a first land use or environmental review filing
                  {activity.newEstimated && (
                    <>
                      ; includes <Definition term="estimated">estimated</Definition> homes
                    </>
                  )}
                </>
              }
            />
            {focusPermits && (
              <Stat
                className="sm:col-span-2"
                value={homes(focusPermits.homes)}
                label={`homes in new building permits${focusPermits.coverage === "partial" ? " so far" : ""}`}
                detail={`${homes(focusPermits.jobs)} new buildings received their first building permit. This counts every new home, market-rate included.`}
              />
            )}
          </dl>
          <CardFooter inset="5">
            <SourceNote source={activitySources} asOf={retrieved ? `Records retrieved ${date(retrieved)}` : "Not yet retrieved"} />
            <Tray>
              <p>
                The finished homes were started before the pledge, so they are not part of the {homes(progress.goalHomes)}. Their dates come from
                the Department of Buildings&apos; certificates of occupancy, published daily.
              </p>
              <p>Lottery openings come from Housing Connect listings, updated monthly.</p>
              <p>
                Approvals and first filings come from the Department of City Planning&apos;s Zoning Application Portal and the city&apos;s
                environmental review records. These projects feed the pipeline and the forecast, and their homes count only once they start.
              </p>
              {focusPermits && (
                <p>
                  Permits come from the Department of Buildings&apos; job filings, updated daily. They count every new home in a new building,
                  market-rate included, so they show where building is headed rather than progress toward the pledge.
                </p>
              )}
              <p>Records filed late can still add to these counts.</p>
              <SourceLine source={activitySources} asOf={retrieved ? `Records retrieved ${date(retrieved)}.` : "Not yet retrieved."} />
            </Tray>
          </CardFooter>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Ramp chart */}
        <Figure
          title="Homes started each fiscal year, and the yearly targets"
          intro={
            beforeTotals.length > 0 && (
              <>
                Before the pledge, the city started {homes(Math.min(...beforeTotals.map((b) => b.homes)))} to{" "}
                {homes(Math.max(...beforeTotals.map((b) => b.homes)))} homes a year. The pledge averages {homes(AVERAGE)} a year.
              </>
            )
          }
          legend={
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Key swatch="bg-before">Before the pledge</Key>
              <Key swatch="bg-city">City-financed</Key>
              <Key swatch="bg-required">Required share</Key>
              <Key swatch="hatch-city">Best guess</Key>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="text-brand">
                  ◆
                </span>{" "}
                Published target
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="text-brand">
                  ◇
                </span>{" "}
                Estimated target
              </span>
            </span>
          }
          notes={
            <>
              {beforeTotals.length > 0 &&
                `The years before the pledge are ${fiscalYearsLabel(beforeTotals[0].fiscalYear, beforeTotals.at(-1)!.fiscalYear)}, counted the same way as the pledge years. `}
              {published.length > 0 && (
                <>
                  Published targets: {published.map((r) => `${homes(r.targetHomes)} in ${fiscalYearLabel(r.fiscalYear)}`).join(" and ")}.
                  {interpolated.length > 0 &&
                    ` ${fiscalYearsLabel(interpolated[0].fiscalYear, interpolated.at(-1)!.fiscalYear)} are estimated on a straight line between them.`}
                  {derived.length > 0 &&
                    ` ${fiscalYearsLabel(derived[0].fiscalYear, derived.at(-1)!.fiscalYear)} are what is left to reach ${homes(progress.goalHomes)}, spread evenly.`}
                </>
              )}
            </>
          }
          table={{
            columns: ["Fiscal year", "Homes started", "Target", "Kind of target"],
            rows: rampYears.map((fy) => {
              const target = ramp.find((r) => r.fiscalYear === fy);
              return [
                String(fy),
                totals.has(fy) ? homes(totals.get(fy)!) : fy < firstPledgeYear ? "0" : "not yet published",
                target ? homes(target.targetHomes) : "",
                target ? targetKindLabel(target.targetKind) : "Before the pledge",
              ];
            }),
          }}
          source={[production, plan]}
          asOf={`${asOf} Targets as published in the plan.`}
          asOfShort={`${asOfShort}; targets as published`}
        >
          <RampChart bars={bars} targets={targets} firstPledgeYear={firstPledgeYear} average={AVERAGE} />
        </Figure>

        {/* Fan chart */}
        {end ? (
          <Figure
            title="If today's pace continues"
            intro={
              <p>
                The city would start <span className="font-semibold">{range(end.low, end.high)}</span> homes by {date(progress.pledgeLastDay)},
                against a goal of {homes(progress.goalHomes)}
                {end.high < progress.goalHomes ? `: ${range(progress.goalHomes - end.high, progress.goalHomes - end.low)} short.` : "."}
              </p>
            }
            legend={
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                <Key swatch="bg-total/20">
                  <Definition term="forecast_range">8 in 10 simulated outcomes</Definition>
                </Key>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block h-0.5 w-4 bg-total" /> Middle estimate
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dashed border-ink-2" /> Yearly targets added up
                </span>
              </span>
            }
            notes={
              <>
                <p>The band is the forecast range; the line is the middle estimate.</p>
                {backtest.length > 0 && (
                  <p className="mt-2">
                    <Definition term="back_test">Checked against the past</Definition>: run on data through {date(backtest[0].asOf)}, the
                    method&apos;s range {backtest.every((b) => b.isWithinBand) ? "held" : "did not always hold"} what happened next.{" "}
                    {backtest
                      .filter((b) => b.actualHomes != null)
                      .map((b) => `${fiscalYearLabel(b.fiscalYear)}: ${homesWord(b.actualHomes!)} (range ${range(b.p10, b.p90)}).`)
                      .join(" ")}
                  </p>
                )}
              </>
            }
            table={{
              columns: ["By the end of", "Low end", "Middle estimate", "High end", "Targets added up"],
              rows: series.slice(1).map((p) => [
                fiscalYearLabel(p.fiscalYear),
                homes(p.low),
                homes(p.middle),
                homes(p.high),
                p.target != null ? homes(p.target) : "",
              ]),
            }}
            source={[forecastSource, production]}
            asOf={`${forecast.runs ? `${homes(forecast.runs)} simulated decades. ` : ""}Run ${forecast.runOn ? date(forecast.runOn) : "recently"}, from data through ${
              forecast.asOf ? date(forecast.asOf) : "the latest release"
            } and the projects now in the pipeline.`}
            asOfShort={`Run ${forecast.runOn ? date(forecast.runOn) : "recently"}, from data through ${forecast.asOf ? date(forecast.asOf) : "the latest release"}`}
          >
            <FanChart series={series} goal={progress.goalHomes} actual={actual} />
          </Figure>
        ) : (
          <p className="text-ink-2">The forecast has not run yet.</p>
        )}
      </div>

      <QuarterByQuarter
        activity={quarterly}
        permits={permits}
        sources={sources}
        firstPledgeYear={firstPledgeYear}
        fromFiscalYear={trendsFrom}
        focus={focus}
        quarterTarget={focusTarget ? { fiscalYear: focus.fiscalYear, yearTarget: focusTarget.targetHomes } : null}
        expectedOn={release?.expectedOn ?? null}
        production={production}
        productionAsOf={asOf}
        productionAsOfShort={asOfShort}
      />

      <HomesMix
        rows={mix}
        firstPledgeYear={firstPledgeYear}
        pledgeFirstDay={progress.pledgeFirstDay}
        expectedOn={release?.expectedOn ?? null}
        production={production}
        productionAsOf={asOf}
        productionAsOfShort={asOfShort}
      />

      {/* Progress and goal tiles */}
      <section aria-labelledby="goals" className="flex flex-col gap-4">
        <h2 id="goals" className="text-lg font-semibold tracking-tight">
          {awaiting ? "Waiting for the first pledge-year data" : "Progress and the pledge's other goals"}
        </h2>
        {/* Progress layers */}
        <Card aria-labelledby="layers" className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 id="layers" className="text-lg font-semibold tracking-tight">
              Progress toward {homes(progress.goalHomes)}
            </h2>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
              <Key swatch="bg-city">City-financed</Key>
              <Key swatch="bg-required">Required share</Key>
              <Key swatch="hatch-city">Best guess or estimated</Key>
            </p>
          </div>
          <ProgressLayers layers={layers} goal={progress.goalHomes} />
          <CardFooter inset="5">
            <SourceNote source={[production, lottery]} asOf={asOfShort} />
            <Tray>
              {awaiting && <Expected on={release?.expectedOn}>{releaseWhy}</Expected>}
              <p>
                Each layer sits inside the one before: a home is started, then finished, then occupied.
                {awaiting && " The bars stay empty until pledge-year data is published."}
              </p>
              <SourceLine source={[production, lottery]} asOf={asOf} />
            </Tray>
          </CardFooter>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SourceTile
            accent="deep"
            label={<Definition term="deeply_affordable">Deeply affordable homes started</Definition>}
            value={awaiting ? "Waiting for data" : range(progress.deeplyAffordableLow, progress.deeplyAffordableHigh)}
            pending={awaiting}
            meta={`Goal: ${homes(progress.deeplyAffordableGoal ?? 0)} by ${date(progress.pledgeLastDay)}`}
            source={production}
            asOf={asOf}
            asOfShort={asOfShort}
          >
            {awaiting && <Expected on={release?.expectedOn}>{releaseWhy}</Expected>}
            <p>Shown as a range because the data groups incomes in bands that cross the line.</p>
          </SourceTile>
          <SourceTile
            accent="brown"
            label={<Definition term="formerly_homeless">Homes for formerly homeless households</Definition>}
            value={progress.formerlyHomelessHomes != null ? homes(progress.formerlyHomelessHomes) : "Waiting for data"}
            pending={progress.formerlyHomelessHomes == null}
            meta={`Goal: ${homes(progress.formerlyHomelessGoal ?? 0)}${
              progress.formerlyHomelessLatestHomes != null && progress.formerlyHomelessLatestFiscalYear != null
                ? `. Latest report: ${homes(progress.formerlyHomelessLatestHomes)} in ${fiscalYearLabel(progress.formerlyHomelessLatestFiscalYear)}`
                : ""
            }`}
            source={{
              name: progress.formerlyHomelessLatestReport ?? "Mayor's Management Report",
              url: progress.formerlyHomelessLatestSourceUrl,
            }}
            asOf={`${homelessAsOf}.`}
            asOfShort={homelessAsOf}
          >
            {progress.formerlyHomelessHomes == null && (
              <Expected on={managementReportDeadlines(firstPledgeYear).preliminary} by>
                That is the City Charter&apos;s deadline for the Preliminary Mayor&apos;s Management Report, the first report to cover part of{" "}
                {fiscalYearLabel(firstPledgeYear)}. The count for the whole year is due by {date(managementReportDeadlines(firstPledgeYear).full)}, with
                the full report.
                {deadlineSource?.url && (
                  <>
                    {" "}
                    <a href={deadlineSource.url} className="underline underline-offset-2">
                      Deadlines, from the City Comptroller
                    </a>
                    .
                  </>
                )}
              </Expected>
            )}
            {progress.formerlyHomelessLatestFiscalYear != null && progress.formerlyHomelessLatestFiscalYear < firstPledgeYear && (
              <p>The latest report, shown above, covers the year before the pledge.</p>
            )}
          </SourceTile>
          <SourceTile
            accent="brand"
            label={<Definition term="preserved">Preserved homes</Definition>}
            value={awaiting ? "Waiting for data" : homes(progress.preservedHomes)}
            pending={awaiting}
            meta={`Goal: ${homes(progress.preservedGoal ?? 0)} existing homes kept affordable`}
            source={production}
            asOf={asOf}
            asOfShort={asOfShort}
          >
            {awaiting && <Expected on={release?.expectedOn}>{releaseWhy}</Expected>}
            <p>This is a separate pledge from the new homes.</p>
          </SourceTile>
          <SourceTile
            accent="plum"
            label="The city's own count would add"
            value={awaiting ? "Waiting for data" : homesWord(progress.downPaymentAssistanceHomes)}
            pending={awaiting}
            meta={
              <>
                <Definition term="down_payment_assistance">Down payment assistance</Definition> purchases
              </>
            }
            source={production}
            asOf={asOf}
            asOfShort={asOfShort}
          >
            {awaiting && <Expected on={release?.expectedOn}>{releaseWhy}</Expected>}
            <p>The city includes them in its count of new homes; this tracker shows them here because no new home is built.</p>
          </SourceTile>
        </div>
      </section>
    </main>
  );
}
