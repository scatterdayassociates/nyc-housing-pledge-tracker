import { BestGuessMarker } from "@/components/BestGuessMarker";
import { Definition } from "@/components/Definition";
import { FanChart } from "@/components/FanChart";
import { Figure, Key } from "@/components/Figure";
import { ProgressLayers, type Layer } from "@/components/ProgressLayers";
import { RampChart } from "@/components/RampChart";
import { SourceLine, type SourceInfo } from "@/components/SourceLine";
import { SourceTile } from "@/components/SourceTile";
import { date, fiscalYearLabel, fiscalYearsLabel, homes, homesWord, range } from "@/lib/format";
import { isBestGuess, targetKindLabel } from "@/lib/labels";
import {
  getBacktest,
  getForecast,
  getPledgeProgressByChannel,
  getProgress,
  getRamp,
  getSources,
  getYearlyStarts,
  type Progress,
  type Source,
} from "@/lib/queries";
import { fanSeries, rampBars, rampTotals } from "@/lib/shape";

const AVERAGE = 20_000;

function info(source: Source | undefined, fallback: string): SourceInfo {
  return source ? { name: source.name, publisher: source.publisher, url: source.url } : { name: fallback };
}

function dataAsOf(progress: Progress): string {
  if (!progress.dataThrough) return "Not yet published.";
  return `Data through ${date(progress.dataThrough)}${progress.dataPublishedOn ? `, published ${date(progress.dataPublishedOn)}` : ""}.`;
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
        <h1 className="text-3xl font-semibold tracking-tight">Housing Pledge Tracker</h1>
        <p>The data pipeline has not run yet, so there are no figures to show.</p>
      </main>
    );
  }

  const production = info(sources.hpd_production_buildings, "Affordable Housing Production by Building");
  const plan = info(sources["seed:targets"], "Block by Block: The Housing Plan for a New Era");
  const awaiting = progress.status === "awaiting_data";
  const firstPledgeYear = ramp[0]?.fiscalYear ?? progress.baselineFiscalYear + 1;
  const lastPledgeYear = ramp.at(-1)?.fiscalYear ?? firstPledgeYear + 9;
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
  const forecastSource: SourceInfo = { name: "this tracker's forecast", url: "/how-we-count#forecast" };

  return (
    <main className="flex flex-col gap-8 sm:gap-10">
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Scoreboard</h1>
        <p className="max-w-3xl text-lg leading-relaxed sm:text-xl">
          New York City pledged to start {homes(progress.goalHomes)} new income-restricted homes from {date(progress.pledgeFirstDay)} to{" "}
          {date(progress.pledgeLastDay)} ({fiscalYearLabel(firstPledgeYear)} through {fiscalYearLabel(lastPledgeYear)}).
        </p>
      </section>

      {/* Headline */}
      <section aria-labelledby="headline" className="flex flex-col gap-4 rounded-lg border-l-4 border-ink bg-surface p-5 sm:p-7">
        {awaiting ? (
          <>
            <h2 id="headline" className="text-sm font-semibold tracking-wide text-ink-2 uppercase">
              Waiting for the first pledge-year data
            </h2>
            <p className="max-w-3xl leading-relaxed">
              The pledge began {date(progress.pledgeFirstDay)}. The city&apos;s production data so far runs through{" "}
              {progress.dataThrough ? date(progress.dataThrough) : "an earlier date"}, the day before, so no pledge-year starts are published yet.
            </p>
            {progress.baselineStartedHomes != null && (
              <div className="flex flex-col gap-1">
                <p className="text-5xl font-semibold tracking-tight sm:text-6xl">{homesWord(progress.baselineStartedHomes)}</p>
                <p className="max-w-3xl leading-relaxed">
                  <Definition term="started">started</Definition> in {fiscalYearLabel(progress.baselineFiscalYear)}, the year before the pledge,
                  counted the way this tracker counts.
                  {progress.baselineCityCountHomes != null && progress.baselineCityCountHomes > progress.baselineStartedHomes && (
                    <>
                      {" "}
                      The city&apos;s own count is {homes(progress.baselineCityCountHomes)}: it also includes{" "}
                      {homes(progress.baselineCityCountHomes - progress.baselineStartedHomes)}{" "}
                      <Definition term="down_payment_assistance">down payment assistance</Definition> purchases, which add no new home.
                    </>
                  )}
                </p>
              </div>
            )}
          </>
        ) : (
          <>
            <h2 id="headline" className="text-sm font-semibold tracking-wide text-ink-2 uppercase">
              Progress so far
            </h2>
            <p className="text-5xl font-semibold tracking-tight sm:text-6xl">{homesWord(progress.startedHomes)}</p>
            <p className="max-w-3xl leading-relaxed">
              <Definition term="started">started</Definition> since {date(progress.pledgeFirstDay)}.
              {progress.expectedToDate != null && progress.dataThrough && (
                <>
                  {" "}
                  <Definition term="expected_to_date">Expected by</Definition> {date(progress.dataThrough)}: {homes(progress.expectedToDate)}.
                </>
              )}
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
              <BestGuessMarker
                confidence={progress.lowestConfidence!}
                detail={`${homes(progress.startedBestGuessHomes)} of these homes come from programs the city has not plainly said it counts.`}
              />
            )}
          </>
        )}
        <SourceLine source={production} asOf={asOf} />
      </section>

      {/* Progress layers */}
      <section aria-labelledby="layers" className="flex flex-col gap-4 rounded-lg border border-grid bg-surface p-4 sm:p-6">
        <h2 id="layers" className="text-lg font-semibold tracking-tight sm:text-xl">
          Progress toward {homes(progress.goalHomes)}
        </h2>
        <p className="text-sm text-ink-2">
          <Key swatch="bg-city">City-financed</Key> <span className="mx-2" /> <Key swatch="bg-required">Required share</Key>{" "}
          <span className="mx-2" /> <Key swatch="hatch-city">Lighter, with lines: best guess or estimated</Key>
        </p>
        <ProgressLayers layers={layers} goal={progress.goalHomes} />
        <p className="text-sm leading-relaxed text-ink-2">
          Each layer sits inside the one before: a home is started, then finished, then occupied.
          {awaiting && " The bars stay empty until pledge-year data is published."}
        </p>
        <SourceLine source={[production, info(sources.lottery_buildings, "Housing Connect advertised lotteries")]} asOf={asOf} />
      </section>

      {/* Goal tiles */}
      <section aria-labelledby="goals" className="flex flex-col gap-3">
        <h2 id="goals" className="sr-only">
          The pledge&apos;s other goals
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <SourceTile
            label={<Definition term="deeply_affordable">Deeply affordable homes started</Definition>}
            value={awaiting ? "Waiting for data" : range(progress.deeplyAffordableLow, progress.deeplyAffordableHigh)}
            source={production}
            asOf={asOf}
          >
            Goal: {homes(progress.deeplyAffordableGoal ?? 0)} by {date(progress.pledgeLastDay)}. Shown as a range because the data groups incomes in
            bands that cross the line.
          </SourceTile>
          <SourceTile
            label={<Definition term="formerly_homeless">Homes for formerly homeless households</Definition>}
            value={progress.formerlyHomelessHomes != null ? homes(progress.formerlyHomelessHomes) : "Waiting for the first pledge-year report"}
            source={{
              name: progress.formerlyHomelessLatestReport ?? "Mayor's Management Report",
              url: progress.formerlyHomelessLatestSourceUrl,
            }}
            asOf={
              progress.formerlyHomelessLatestFiscalYear
                ? `Latest figures cover ${fiscalYearLabel(progress.formerlyHomelessLatestFiscalYear)}.`
                : "Not yet reported."
            }
          >
            Goal: {homes(progress.formerlyHomelessGoal ?? 0)}.
            {progress.formerlyHomelessLatestHomes != null && progress.formerlyHomelessLatestFiscalYear != null && (
              <>
                {" "}
                Latest report: {homes(progress.formerlyHomelessLatestHomes)} in {fiscalYearLabel(progress.formerlyHomelessLatestFiscalYear)}
                {progress.formerlyHomelessLatestFiscalYear < firstPledgeYear ? ", the year before the pledge" : ""}.
              </>
            )}
          </SourceTile>
          <SourceTile
            label={<Definition term="preserved">Preserved homes</Definition>}
            value={awaiting ? "Waiting for data" : homes(progress.preservedHomes)}
            source={production}
            asOf={asOf}
          >
            Goal: {homes(progress.preservedGoal ?? 0)} existing homes kept affordable. This is a separate pledge from the new homes.
          </SourceTile>
          <SourceTile
            label="The city's own count would add"
            value={awaiting ? "Waiting for data" : homesWord(progress.downPaymentAssistanceHomes)}
            source={production}
            asOf={asOf}
          >
            <Definition term="down_payment_assistance">Down payment assistance</Definition> purchases. The city includes them in its count of new
            homes; this tracker shows them here because no new home is built.
          </SourceTile>
        </div>
      </section>

      {/* Ramp chart */}
      <Figure
        title="Homes started each fiscal year, and the yearly targets"
        intro={
          beforeTotals.length > 0 && (
            <>
              In {fiscalYearsLabel(beforeTotals[0].fiscalYear, beforeTotals.at(-1)!.fiscalYear)}, before the pledge, the city started between {homes(Math.min(...beforeTotals.map((b) => b.homes)))} and{" "}
              {homes(Math.max(...beforeTotals.map((b) => b.homes)))} homes a year, counted the same way. The pledge averages {homes(AVERAGE)} a year.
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
              <span aria-hidden="true">◆</span> Published target
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true">◇</span> Estimated target
            </span>
          </span>
        }
        notes={
          published.length > 0 && (
            <>
              Published targets: {published.map((r) => `${homes(r.targetHomes)} in ${fiscalYearLabel(r.fiscalYear)}`).join(" and ")}.
              {interpolated.length > 0 &&
                ` ${fiscalYearsLabel(interpolated[0].fiscalYear, interpolated.at(-1)!.fiscalYear)} are estimated on a straight line between them.`}
              {derived.length > 0 &&
                ` ${fiscalYearsLabel(derived[0].fiscalYear, derived.at(-1)!.fiscalYear)} are what is left to reach ${homes(progress.goalHomes)}, spread evenly.`}
            </>
          )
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
      >
        <RampChart bars={bars} targets={targets} firstPledgeYear={firstPledgeYear} average={AVERAGE} />
      </Figure>

      {/* Fan chart */}
      {end ? (
        <Figure
          title="If today's pace continues"
          intro={
            <p>
              The city would start {range(end.low, end.high)} homes by {date(progress.pledgeLastDay)}, against a goal of {homes(progress.goalHomes)}
              {end.high < progress.goalHomes
                ? `: between ${range(progress.goalHomes - end.high, progress.goalHomes - end.low)} short.`
                : "."}{" "}
              The band is the <Definition term="forecast_range">forecast range</Definition>; the line is the middle estimate.
            </p>
          }
          legend={
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Key swatch="bg-ink/15">8 in 10 simulated outcomes</Key>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block h-0.5 w-4 bg-ink" /> Middle estimate
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dashed border-ink-2" /> Yearly targets added up
              </span>
            </span>
          }
          notes={
            backtest.length > 0 && (
              <p>
                <Definition term="back_test">Checked against the past</Definition>: run on data through {date(backtest[0].asOf)}, the method&apos;s
                range {backtest.every((b) => b.isWithinBand) ? "held" : "did not always hold"} what happened next.{" "}
                {backtest
                  .filter((b) => b.actualHomes != null)
                  .map((b) => `${fiscalYearLabel(b.fiscalYear)}: ${homesWord(b.actualHomes!)} (range ${range(b.p10, b.p90)}).`)
                  .join(" ")}
              </p>
            )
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
        >
          <FanChart series={series} goal={progress.goalHomes} actual={actual} />
        </Figure>
      ) : (
        <p className="text-ink-2">The forecast has not run yet.</p>
      )}
    </main>
  );
}
