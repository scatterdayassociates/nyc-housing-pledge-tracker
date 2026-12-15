// The Scoreboard's "Quarter by quarter" section: homes started each quarter, homes in new building
// permits each quarter, and small charts of homes reaching each step. Drawn on the server; the
// charts themselves draw in the browser from the plain numbers passed to them.

import { Definition } from "@/components/Definition";
import { Figure, Key } from "@/components/Figure";
import { QuarterLines, type LinePoint } from "@/components/QuarterLines";
import type { SourceInfo } from "@/components/SourceLine";
import { StepSpark } from "@/components/StepSpark";
import { date, fiscalQuarterLabel, fiscalYearLabel, fiscalYearsLabel, homes, homesWord, monthSpan, percent } from "@/lib/format";
import { ACTIVITY_STEPS } from "@/lib/labels";
import type { Source } from "@/lib/queries";
import {
  clipCeiling,
  firstMissingQuarter,
  fourQuarterAverage,
  lastWithData,
  permitTotals,
  quarterPoints,
  type PermitQuarterRow,
  type QuarterPoint,
  type QuarterlyActivityRow,
} from "@/lib/trends";

function info(sources: Record<string, Source>, key: string, fallback: string): SourceInfo {
  const s = sources[key];
  return s ? { name: s.name, publisher: s.publisher, url: s.url } : { name: fallback };
}

function quarterName(p: { fiscalYear: number; quarter: number }): string {
  return fiscalQuarterLabel(p.fiscalYear, p.quarter as 1 | 2 | 3 | 4);
}

function linePoints(points: QuarterPoint[], what: string): LinePoint[] {
  return points.map((p) => ({
    x: p.x,
    homes: p.homes,
    partial: p.partial,
    title: `${quarterName(p)}\n${monthSpan(p.firstDay, p.lastDay)}${p.partial ? ", so far" : ""}\n${p.homes != null ? `${homes(p.homes)} ${what}` : "Not yet published"}${
      p.estimated ? "\nIncludes estimated homes" : ""
    }`,
  }));
}

const STEP_SOURCES: Record<string, string[]> = {
  started: ["hpd_production_buildings"],
  first_permit: ["dob_now_filings", "dob_legacy_filings", "housing_database"],
  finished: ["dob_now_certificates", "dob_legacy_certificates", "hpd_production_buildings"],
  lottery_opened: ["lotteries"],
  landuse_approved: ["landuse_projects"],
  first_public_trace: ["review_projects", "landuse_projects", "dob_now_filings"],
};

export function QuarterByQuarter({
  activity,
  permits,
  sources,
  firstPledgeYear,
  fromFiscalYear,
  focus,
  quarterTarget,
  expectedOn,
  production,
  productionAsOf,
  productionAsOfShort,
}: {
  activity: QuarterlyActivityRow[];
  permits: PermitQuarterRow[];
  sources: Record<string, Source>;
  firstPledgeYear: number;
  fromFiscalYear: number;
  focus: { fiscalYear: number; quarter: 1 | 2 | 3 | 4 };
  quarterTarget: { fiscalYear: number; yearTarget: number } | null;
  expectedOn: string | null;
  production: SourceInfo;
  productionAsOf: string;
  productionAsOfShort: string;
}) {
  if (activity.length === 0 && permits.length === 0) return null;
  const lastYear = Math.max(...activity.map((r) => r.fiscalYear), ...permits.map((r) => r.fiscalYear), fromFiscalYear);

  // Homes started each quarter.
  const started = quarterPoints(
    activity.filter((r) => r.step === "started"),
    fromFiscalYear,
  );
  const average = fourQuarterAverage(started);
  const missing = firstMissingQuarter(started);
  const beforePledge = started.filter((p) => p.fiscalYear < firstPledgeYear && p.homes != null);
  const beforeTotal = beforePledge.reduce((sum, p) => sum + (p.homes ?? 0), 0);
  const busyQuarters = beforePledge.filter((p) => p.quarter === 2 || p.quarter === 4).reduce((sum, p) => sum + (p.homes ?? 0), 0);
  const latestAverage = average.at(-1);
  const perQuarter = quarterTarget ? quarterTarget.yearTarget / 4 : null;

  // Homes in new building permits each quarter.
  const permitPoints = quarterPoints(permitTotals(permits), fromFiscalYear);
  const trackedPermits = quarterPoints(
    activity.filter((r) => r.step === "first_permit"),
    fromFiscalYear,
  );
  const ceiling = clipCeiling(permitPoints.map((p) => p.homes));
  const focusPermit = permitPoints.find((p) => p.fiscalYear === focus.fiscalYear && p.quarter === focus.quarter && !p.partial);
  const higherBefore = focusPermit ? permitPoints.findLast((p) => p.x < focusPermit.x && (p.homes ?? 0) >= (focusPermit.homes ?? 0)) : undefined;
  const permitsThrough = permits.find((r) => r.dataThrough)?.dataThrough ?? null;
  const offScale = ceiling != null ? permitPoints.find((p) => (p.homes ?? 0) > ceiling) : undefined;
  const permitSources = [
    info(sources, "dob_now_filings", "Department of Buildings job filings"),
    info(sources, "dob_legacy_filings", "Department of Buildings job filings, older system"),
    info(sources, "housing_database", "Housing Database"),
  ];
  const permitsAsOfShort = permitsThrough ? `Permits through ${date(permitsThrough)}` : "Not yet retrieved";

  // Small charts of each step.
  const steps = Object.keys(ACTIVITY_STEPS).map((step) => ({
    step,
    points: quarterPoints(
      activity.filter((r) => r.step === step),
      fromFiscalYear,
    ),
  }));
  const stepValues = steps.flatMap((s) => s.points.map((p) => p.homes));
  const stepCeiling = clipCeiling(stepValues);
  const top = stepCeiling ?? Math.max(1, ...stepValues.map((v) => v ?? 0)) * 1.1;
  const stepOffScale = stepCeiling != null ? steps.flatMap((s) => s.points.filter((p) => (p.homes ?? 0) > stepCeiling).map((p) => ({ step: s.step, p }))) : [];
  const stepSourceKeys = [...new Set(Object.values(STEP_SOURCES).flat())];
  const stepSources = stepSourceKeys.map((key) => info(sources, key, key));
  const retrieved = stepSourceKeys
    .map((key) => sources[key]?.retrievedOn)
    .filter((d): d is string => Boolean(d))
    .sort()[0];
  const recordsAsOf = retrieved ? `Records retrieved ${date(retrieved)}` : "Not yet retrieved";
  const quarters = steps[0]?.points ?? [];

  return (
    <section aria-labelledby="quarters" className="flex flex-col gap-4">
      <h2 id="quarters" className="text-lg font-semibold tracking-tight">
        Quarter by quarter
      </h2>
      <div className="grid gap-4 xl:grid-cols-2">
        <Figure
          title="Homes started each quarter"
          intro={
            <>
              Income-restricted homes, counted the way this tracker counts.
              {beforeTotal > 0 && (
                <>
                  {" "}
                  Starts bunch up in the second and fourth quarters (October to December and April to June): {percent(busyQuarters / beforeTotal)} of the
                  homes started in {fiscalYearsLabel(beforePledge[0].fiscalYear, beforePledge.at(-1)!.fiscalYear)}, so the average of four quarters is the
                  steadier read
                  {latestAverage ? `: ${homes(latestAverage.homes)} a quarter in ${fiscalYearLabel(latestAverage.fiscalYear)}` : ""}.
                </>
              )}
            </>
          }
          legend={
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Key swatch="bg-total">Each quarter</Key>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dashed border-total" /> Average of the last four quarters
              </span>
              {perQuarter != null && (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dotted border-ink-2" />{" "}
                  {quarterTarget ? `${homes(perQuarter)} a quarter: the ${fiscalYearLabel(quarterTarget.fiscalYear)} target, spread evenly` : "Target, spread evenly"}
                </span>
              )}
              {missing && (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block size-2.5 rounded-full border-2 border-total" /> Not yet published
                </span>
              )}
            </span>
          }
          notes={
            <>
              <p>
                A fiscal year&apos;s first quarter runs July to September, its second October to December, its third January to March and its fourth
                April to June.
              </p>
              {perQuarter != null && quarterTarget && (
                <p className="mt-2">
                  The dotted line is the {fiscalYearLabel(quarterTarget.fiscalYear)} target of {homes(quarterTarget.yearTarget)} spread evenly,{" "}
                  {homes(perQuarter)} a quarter. Starts are not even through the year, so compare it with the four-quarter average rather than with
                  any one quarter.
                </p>
              )}
              {missing && (
                <p className="mt-2">
                  {quarterName(missing)} is not published yet{expectedOn ? `; it is expected ${date(expectedOn)}` : ""}.
                </p>
              )}
            </>
          }
          table={{
            columns: ["Quarter", "Months", "Homes started", "Average of the last four quarters"],
            rows: started.map((p) => {
              const avg = average.find((a) => a.x === p.x);
              return [quarterName(p), monthSpan(p.firstDay, p.lastDay), p.homes != null ? homes(p.homes) : "not yet published", avg ? homes(avg.homes) : ""];
            }),
          }}
          source={production}
          asOf={productionAsOf}
          asOfShort={productionAsOfShort}
        >
          <QuarterLines
            series={[{ key: "started", label: "Homes started", color: "var(--total)", points: linePoints(started, "homes started") }]}
            average={average.map((a) => ({ x: a.x, homes: a.homes, title: `Average of the four quarters ending with the ${quarterName(a).split(", ")[1]} of ${fiscalYearLabel(a.fiscalYear)}\n${homes(a.homes)} homes a quarter` }))}
            reference={
              perQuarter != null && quarterTarget
                ? {
                    value: perQuarter,
                    label: `${homes(perQuarter)} a quarter: the ${fiscalYearLabel(quarterTarget.fiscalYear)} target, spread evenly`,
                  }
                : undefined
            }
            pledgeX={firstPledgeYear}
            expected={missing ? { x: missing.x, label: expectedOn ? `Expected ${date(expectedOn)}` : "Not yet published" } : null}
            ariaLabel="Homes started each fiscal quarter"
          />
        </Figure>

        <Figure
          title="Homes in new building permits each quarter"
          intro={
            <>
              Every new home in a new building, market-rate included.
              {focusPermit && focusPermit.homes != null && (
                <>
                  {" "}
                  Permits already reach into the pledge: {homesWord(focusPermit.homes)} in its first quarter
                  {higherBefore ? `, the most in any quarter since ${monthSpan(higherBefore.firstDay, higherBefore.lastDay)}` : ", the most in any quarter shown"}.
                </>
              )}
            </>
          }
          legend={
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Key swatch="bg-total">All new homes</Key>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block size-3 rounded-sm" style={{ background: "var(--brown)" }} /> Homes in income-restricted
                projects this tracker follows
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block size-2.5 rounded-full border-2 border-total" /> Quarter so far
              </span>
            </span>
          }
          notes={
            <>
              <p>
                A new building counts in the quarter of its first building permit. A building found in more than one source counts once, with its
                earliest permit date and the Housing Database&apos;s count of homes where it has one. Withdrawn jobs and buildings with no homes are
                left out.
              </p>
              <p className="mt-2">
                Permits count every new home, so they show where building is headed rather than progress toward the pledge. The second line counts
                the homes in buildings of income-restricted projects this tracker links to a permit; those homes count toward the pledge only once
                their project starts.
              </p>
              {offScale && offScale.homes != null && (
                <p className="mt-2">
                  {monthSpan(offScale.firstDay, offScale.lastDay)} is drawn at the top of the chart: its {homesWord(offScale.homes)} would flatten
                  every other quarter. Its figure is in the table.
                </p>
              )}
            </>
          }
          table={{
            columns: ["Quarter", "Months", "All new homes permitted", "New buildings", "Homes in income-restricted projects tracked here"],
            rows: permitPoints.map((p) => {
              const tracked = trackedPermits.find((t) => t.x === p.x);
              return [
                quarterName(p),
                `${monthSpan(p.firstDay, p.lastDay)}${p.partial ? ", so far" : ""}`,
                p.homes != null ? homes(p.homes) : "",
                p.units != null ? homes(p.units) : "",
                tracked?.homes != null ? homes(tracked.homes) : "",
              ];
            }),
          }}
          source={permitSources}
          asOf={`${permitsAsOfShort}, the latest permit date in the data.`}
          asOfShort={permitsAsOfShort}
        >
          <QuarterLines
            series={[
              { key: "permits", label: "All new homes", color: "var(--total)", points: linePoints(permitPoints, "new homes permitted") },
              { key: "tracked", label: "Income-restricted projects", color: "var(--brown)", points: linePoints(trackedPermits, "homes in income-restricted projects") },
            ]}
            pledgeX={firstPledgeYear}
            ceiling={ceiling}
            ariaLabel="Homes in new building permits each fiscal quarter"
          />
        </Figure>
      </div>

      <Figure
        title="City record activity each quarter, by step"
        intro={
          <>
            Income-restricted homes reaching each step, one small chart per step, all on the same scale. Only{" "}
            <Definition term="started">started</Definition> homes count toward the pledge.
          </>
        }
        legend={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dashed border-ink-2" /> Pledge begins
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block size-2.5 rounded-full border-2 border-total" /> Quarter so far
            </span>
          </span>
        }
        notes={
          <>
            <p>
              Started counts homes by their project&apos;s start date in the housing agency&apos;s production data. Permit issued, finished and
              lottery opened count the homes in each building of a tracked project on the date of its record. Land use approved and new projects
              seen count the homes in <Definition term="candidate">candidate projects</Definition>, some of them{" "}
              <Definition term="estimated">estimated</Definition> from the project&apos;s size; candidates that state no number of homes add none.
            </p>
            {stepOffScale.map(({ step, p }) => (
              <p key={`${step}-${p.x}`} className="mt-2">
                {ACTIVITY_STEPS[step].name}, {monthSpan(p.firstDay, p.lastDay)}: {homesWord(p.homes ?? 0)}, drawn at the top of its chart and marked
                with a triangle so the other quarters stay readable.
              </p>
            ))}
            <p className="mt-2">Records filed late can still add to recent quarters.</p>
          </>
        }
        table={{
          columns: ["Quarter", ...Object.values(ACTIVITY_STEPS).map((s) => s.name)],
          rows: quarters.map((q, i) => [
            `${quarterName(q)}${q.partial ? ", so far" : ""}`,
            ...steps.map((s) => {
              const p = s.points[i];
              return p?.homes != null ? homes(p.homes) : "not yet published";
            }),
          ]),
        }}
        source={stepSources}
        asOf={`${recordsAsOf}. ${productionAsOf}`}
        asOfShort={recordsAsOf}
      >
        <ul className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map(({ step, points }) => {
            const latest = lastWithData(points.filter((p) => !p.partial));
            const next = firstMissingQuarter(points);
            const name = ACTIVITY_STEPS[step];
            return (
              <li key={step} className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold">{name.name}</h3>
                <p className="text-xs leading-relaxed text-ink-2">
                  {latest && latest.homes != null ? (
                    <>
                      <span className="text-base font-bold text-ink tabular-nums">{homes(latest.homes)}</span> {name.homesLabel},{" "}
                      {quarterName(latest)}
                    </>
                  ) : (
                    "No data yet"
                  )}
                  {next && expectedOn && step === "started" && (
                    <>
                      . {quarterName(next)}: expected {date(expectedOn)}
                    </>
                  )}
                </p>
                <StepSpark
                  points={linePoints(points, name.homesLabel)}
                  top={top}
                  pledgeX={firstPledgeYear}
                  first={fromFiscalYear}
                  last={lastYear}
                  color="var(--total)"
                  ariaLabel={`${name.name}: homes each fiscal quarter`}
                />
              </li>
            );
          })}
        </ul>
      </Figure>
    </section>
  );
}
