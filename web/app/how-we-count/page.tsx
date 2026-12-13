import type { Metadata } from "next";
import { SourceLine } from "@/components/SourceLine";
import { date, fiscalYearLabel, fiscalYearsLabel, homes, range } from "@/lib/format";
import { GLOSSARY } from "@/lib/glossary";
import { channelLabel, confidenceLabel, countsLabel } from "@/lib/labels";
import { getBacktest, getCountingRules, getForecast, getRamp, getSources } from "@/lib/queries";

export const metadata: Metadata = { title: "How We Count: Housing Pledge Tracker" };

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

export default async function HowWeCountPage() {
  const [rules, ramp, forecast, backtest, sources] = await Promise.all([
    getCountingRules(),
    getRamp(),
    getForecast(),
    getBacktest(),
    getSources(),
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

  return (
    <main className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">How We Count</h1>
        <p className="max-w-3xl text-lg leading-relaxed">
          What counts toward the 200,000, how sure we are, and where each rule comes from. Every number on this site carries the counting rule
          that produced it.
        </p>
      </section>

      <section id="rules" aria-labelledby="rules-heading" className="flex scroll-mt-6 flex-col gap-4">
        <h2 id="rules-heading" className="text-2xl font-semibold tracking-tight">
          Counting rules ({rules.length})
        </h2>
        <ul className="flex flex-col gap-3">
          {rules.map((rule) => (
            <li key={rule.ruleId} id={rule.ruleId} className="scroll-mt-6 rounded-lg border border-grid bg-surface p-4 sm:p-5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <h3 className="font-semibold">{rule.program}</h3>
                <p className="shrink-0 text-sm">
                  <span className="font-semibold">{countsLabel(rule.counts)}</span>
                  <span className="text-ink-2">, {confidenceLabel(rule.confidence).toLowerCase()}</span>
                </p>
              </div>
              <p className="mt-2 text-sm leading-relaxed">{rule.basis}</p>
              <p className="mt-2 text-xs text-ink-2">
                {rule.channel !== "unknown" && `Channel: ${channelLabel(rule.channel)}. `}
                {rule.countsWhen && `Counted from: ${rule.countsWhen.charAt(0).toLowerCase()}${rule.countsWhen.slice(1)}. `}
                Last checked {date(rule.lastChecked)}.
              </p>
              {rule.sources.length > 0 && (
                <p className="mt-1 text-xs text-ink-2">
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
            </li>
          ))}
        </ul>
        <SourceLine
          source={{ name: "Counting rules, checked by hand from published program rules" }}
          asOf={rulesChecked ? `Last checked ${date(rulesChecked)}.` : "Not yet checked."}
        />
      </section>

      <section aria-labelledby="targets-heading" className="flex flex-col gap-3">
        <h2 id="targets-heading" className="text-2xl font-semibold tracking-tight">
          How the yearly targets are built
        </h2>
        <ul className="flex max-w-3xl list-disc flex-col gap-1.5 pl-5 leading-relaxed">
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
      </section>

      <section id="forecast" aria-labelledby="forecast-heading" className="flex scroll-mt-6 flex-col gap-3">
        <h2 id="forecast-heading" className="text-2xl font-semibold tracking-tight">
          Forecast and back-test
        </h2>
        <div className="flex max-w-3xl flex-col gap-3 leading-relaxed">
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
          <p className="text-sm text-ink-2">The full method page, with its known gaps, comes with the next set of screens.</p>
        </div>
        <SourceLine
          source={{ name: "this tracker's forecast" }}
          asOf={forecast.runOn ? `Run ${date(forecast.runOn)}${forecast.asOf ? `, from data through ${date(forecast.asOf)}` : ""}.` : "Not yet run."}
        />
      </section>

      <section id="definitions" aria-labelledby="definitions-heading" className="flex scroll-mt-6 flex-col gap-3">
        <h2 id="definitions-heading" className="text-2xl font-semibold tracking-tight">
          Definitions
        </h2>
        <dl className="grid max-w-4xl gap-x-8 gap-y-4 sm:grid-cols-2">
          {Object.entries(GLOSSARY).map(([key, entry]) => (
            <div key={key} id={`term-${key}`} className="scroll-mt-6">
              <dt className="font-semibold">{entry.term}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed">{entry.text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
