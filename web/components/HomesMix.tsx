// The Scoreboard's "What the homes look like" section: three doughnuts of homes started, split by
// income band, by channel and by zoning path, for a period the reader picks. Every period's
// doughnuts are drawn on the server; the switch only shows one period at a time.

import { Definition } from "@/components/Definition";
import { Doughnut, type DoughnutPart } from "@/components/Doughnut";
import { Figure } from "@/components/Figure";
import { PeriodSwitch, type Period } from "@/components/PeriodSwitch";
import type { SourceInfo } from "@/components/SourceLine";
import { countWord, date, fiscalYearLabel, fiscalYearsLabel, homes } from "@/lib/format";
import { mixCategoryLabel } from "@/lib/labels";
import { mixColor } from "@/lib/palette";
import { mixParts, mixYears, shareText, wholeShares, type MixRow } from "@/lib/trends";

export function doughnutParts(rows: MixRow[], dimension: string, years: number[]): DoughnutPart[] {
  return mixParts(rows, dimension, years).map((p) => {
    const label = mixCategoryLabel(dimension, p.category);
    return { key: p.category, name: label.name, detail: label.detail, homes: p.homes, color: mixColor(dimension, p.category) };
  });
}

export function partsTable(parts: DoughnutPart[]): { columns: string[]; rows: string[][] } {
  const shares = wholeShares(parts.map((p) => p.homes));
  return {
    columns: ["Part", "Homes started", "Share"],
    rows: [
      ...parts.map((p, i) => [p.detail ? `${p.name} (${p.detail})` : p.name, homes(p.homes), shareText(shares[i], p.homes)]),
      ["All", homes(parts.reduce((sum, p) => sum + p.homes, 0)), "100 percent"],
    ],
  };
}

const SPLITS = [
  {
    dimension: "income_band",
    title: "Who the homes are for",
    intro: (
      <>
        Homes by the income they are set aside for, in shares of <Definition term="area_median_income">Area Median Income</Definition>. The plan&apos;s{" "}
        <Definition term="deeply_affordable">deeply affordable</Definition> homes fall in the lowest bands.
      </>
    ),
  },
  {
    dimension: "channel",
    title: "City loan or required share",
    intro: (
      <>
        <Definition term="city_financed">City-financed</Definition> homes have a city loan.{" "}
        <Definition term="required_share">Required-share</Definition> homes are required by a tax incentive or a zoning rule, with no city loan.
      </>
    ),
  },
  {
    dimension: "path",
    title: "Rezoning or existing zoning",
    intro: (
      <>
        Whether the project needed a <Definition term="rezoning">rezoning</Definition> or was{" "}
        <Definition term="as_of_right">allowed under existing zoning</Definition>.
      </>
    ),
  },
] as const;

export function HomesMix({
  rows,
  firstPledgeYear,
  pledgeFirstDay,
  expectedOn,
  production,
  productionAsOf,
  productionAsOfShort,
}: {
  rows: MixRow[];
  firstPledgeYear: number;
  pledgeFirstDay: string;
  expectedOn: string | null;
  production: SourceInfo;
  productionAsOf: string;
  productionAsOfShort: string;
}) {
  const years = mixYears(rows);
  const before = years.filter((y) => y < firstPledgeYear);
  const pledge = years.filter((y) => y >= firstPledgeYear);
  if (before.length === 0 && pledge.length === 0) return null;
  const lastBefore = before.at(-1);
  const fiveBefore = before.slice(-5);

  const periodContent = (periodYears: number[], periodName: string) => (
    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {SPLITS.map((split) => {
        const parts = doughnutParts(rows, split.dimension, periodYears);
        return (
          <Figure
            key={split.dimension}
            title={split.title}
            intro={split.intro}
            table={partsTable(parts)}
            source={production}
            asOf={`${periodName}. ${productionAsOf}`}
            asOfShort={`${periodName}; ${productionAsOfShort.charAt(0).toLowerCase()}${productionAsOfShort.slice(1)}`}
          >
            <Doughnut parts={parts} label={`${split.title}, ${periodName}`} />
          </Figure>
        );
      })}
    </div>
  );

  const periods: Period[] = [];
  if (lastBefore != null) {
    periods.push({ key: "latest", label: fiscalYearLabel(lastBefore), note: "the year before the pledge", content: periodContent([lastBefore], fiscalYearLabel(lastBefore)) });
  }
  if (fiveBefore.length > 1) {
    const name = fiscalYearsLabel(fiveBefore[0], fiveBefore.at(-1)!);
    periods.push({ key: "five", label: name, note: `the ${countWord(fiveBefore.length)} years before the pledge`, content: periodContent(fiveBefore, name) });
  }
  const pledgeName = `Since ${date(pledgeFirstDay)}`;
  periods.push(
    pledge.length > 0
      ? { key: "pledge", label: pledgeName, note: "the pledge years so far", content: periodContent(pledge, pledgeName) }
      : { key: "pledge", label: pledgeName, note: expectedOn ? `Expected ${date(expectedOn)}` : "Not yet published", disabled: true, content: null },
  );

  return (
    <section aria-labelledby="mix" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="mix" className="text-lg font-semibold tracking-tight">
          What the homes look like
        </h2>
        <p className="text-sm leading-relaxed text-ink-2">
          Homes started, counted the way this tracker counts, split three ways. Choose a period.
        </p>
      </div>
      <PeriodSwitch periods={periods} initial={pledge.length > 0 ? "pledge" : "latest"} label="Period shown in the doughnuts" />
    </section>
  );
}
