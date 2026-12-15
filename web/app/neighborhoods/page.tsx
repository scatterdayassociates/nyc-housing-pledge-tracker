import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BoroughLines } from "@/components/BoroughLines";
import { Card, CardFooter, Pill } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Doughnut } from "@/components/Doughnut";
import { Figure } from "@/components/Figure";
import { doughnutParts, partsTable } from "@/components/HomesMix";
import { RankedBars } from "@/components/RankedBars";
import { SourceLine, SourceNote, sourceInfo as info } from "@/components/SourceLine";
import { DistrictMap, mapLegend, type MapDistrict } from "@/components/DistrictMap";
import { Tray } from "@/components/Tray";
import { countWord, date, fiscalYearLabel, fiscalYearsLabel, homes, homesWord } from "@/lib/format";
import { boroughLabel, districtLabel } from "@/lib/labels";
import { BOROUGH_COLORS } from "@/lib/palette";
import { getDistricts, getHomesMix, getPermitsByQuarter, getProgress, getSources, type DistrictRow } from "@/lib/queries";
import { nextQuarterlyRelease } from "@/lib/shape";
import { pageTitle } from "@/lib/site";
import {
  boroughLines,
  districtsForHalf,
  mixYears,
  parseDistrictSort,
  permitsByBorough,
  shareText,
  sortDistricts,
  wholeShares,
  type DistrictSort,
} from "@/lib/trends";

export const metadata: Metadata = { title: pageTitle("Neighborhoods") };

export default function NeighborhoodsPage(props: PageProps<"/neighborhoods">) {
  return (
    <main className="flex flex-col gap-5 lg:gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Neighborhoods</h1>
        <p className="mt-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          Where income-restricted homes are started, by borough and by community district, and where new building permits point next.
        </p>
      </section>
      <Boroughs />
      <Suspense fallback={<p className="text-ink-2">Loading the districts</p>}>
        <Districts searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function Boroughs() {
  const progress = await getProgress();
  if (!progress) return <p>The data pipeline has not run yet, so there are no figures to show.</p>;
  const firstPledgeYear = progress.baselineFiscalYear + 1;
  const [mix, permits, sources, districts] = await Promise.all([
    getHomesMix(firstPledgeYear - 5),
    getPermitsByQuarter(firstPledgeYear),
    getSources(),
    getDistricts(),
  ]);

  const production = info(sources, "hpd_production_buildings", "Affordable Housing Production by Building");
  const asOfShort = progress.dataThrough ? `Data through ${date(progress.dataThrough)}` : "Not yet published";
  const asOf = progress.dataThrough
    ? `Data through ${date(progress.dataThrough)}${progress.dataPublishedOn ? `, published ${date(progress.dataPublishedOn)}` : ""}.`
    : "Not yet published.";

  const years = mixYears(mix);
  const before = years.filter((y) => y < firstPledgeYear);
  const pledge = years.filter((y) => y >= firstPledgeYear);
  const lines = boroughLines(mix, years);
  // The doughnut shows the pledge years once they are published, and the year before until then.
  const shareYears = pledge.length > 0 ? pledge : before.slice(-1);
  const shareName = pledge.length > 0 ? `Since ${date(progress.pledgeFirstDay)}` : before.length > 0 ? fiscalYearLabel(before.at(-1)!) : "";
  const shareParts = doughnutParts(mix, "borough", shareYears);
  const fiveName = before.length > 0 ? fiscalYearsLabel(before[0], before.at(-1)!) : "";
  const fiveBars = lines
    .map((l) => ({
      key: String(l.borough),
      name: boroughLabel(l.borough),
      homes: l.points.filter((p) => p.fiscalYear < firstPledgeYear).reduce((sum, p) => sum + p.homes, 0),
      color: BOROUGH_COLORS[l.borough],
    }))
    .sort((a, b) => b.homes - a.homes);
  // Each borough's 2030 affordable target adds up its community districts' targets.
  const boroughTargets = new Map<number, number>();
  for (const d of districts) {
    if (d.targetAffordable2030 != null) boroughTargets.set(d.borough, (boroughTargets.get(d.borough) ?? 0) + d.targetAffordable2030);
  }
  const hasTargets = boroughTargets.size > 0;
  const targetText = (borough: number) => {
    const target = boroughTargets.get(borough);
    return target != null ? `2030 affordable target: ${homes(target)}` : undefined;
  };
  const fhgs = info(sources, "fair_housing_growth_strategy", "Fair Housing Growth Strategy final report (October 2026)");
  const fiveTotal = fiveBars.reduce((sum, b) => sum + b.homes, 0);
  const fiveShares = wholeShares(fiveBars.map((b) => b.homes));

  const permitYear = Math.max(firstPledgeYear, ...permits.map((r) => r.fiscalYear));
  const permitsThrough = permits.find((r) => r.dataThrough)?.dataThrough ?? null;
  const permitRows = permitsByBorough(permits, permitYear);
  const permitBars = permitRows.map((r) => ({
    key: String(r.borough ?? "unknown"),
    name: r.borough == null ? "Borough not recorded" : boroughLabel(r.borough),
    homes: r.homes,
    color: r.borough == null ? "var(--neutral)" : BOROUGH_COLORS[r.borough],
    detail: `${homes(r.jobs)} new buildings`,
  }));
  const permitTotal = permitBars.reduce((sum, b) => sum + b.homes, 0);
  const permitShares = wholeShares(permitBars.map((b) => b.homes));
  const permitSources = [
    info(sources, "dob_now_filings", "Department of Buildings job filings"),
    info(sources, "dob_legacy_filings", "Department of Buildings job filings, older system"),
    info(sources, "housing_database", "Housing Database"),
  ];
  const permitsAsOfShort = permitsThrough ? `Permits through ${date(permitsThrough)}` : "Not yet retrieved";

  return (
    <section aria-labelledby="boroughs" className="flex flex-col gap-4">
      <h2 id="boroughs" className="text-lg font-semibold tracking-tight">
        Boroughs
      </h2>
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Figure
          title="Homes started by borough, each fiscal year"
          intro={
            pledge.length > 0
              ? "Income-restricted homes started each fiscal year, counted the way this tracker counts."
              : `Income-restricted homes started each fiscal year before the pledge, counted the way this tracker counts. Pledge years join once the housing agency publishes them.`
          }
          table={{
            columns: ["Borough", ...years.map(String)],
            rows: lines.map((l) => [boroughLabel(l.borough), ...l.points.map((p) => homes(p.homes))]),
          }}
          source={production}
          asOf={asOf}
          asOfShort={asOfShort}
        >
          <BoroughLines
            series={lines.map((l) => ({
              key: String(l.borough),
              name: boroughLabel(l.borough),
              color: BOROUGH_COLORS[l.borough],
              points: l.points.map((p) => ({
                ...p,
                title: `${boroughLabel(l.borough)}, ${fiscalYearLabel(p.fiscalYear)}\n${homesWord(p.homes)} started`,
              })),
            }))}
            ariaLabel="Homes started by borough, each fiscal year"
          />
        </Figure>
        <Figure
          title={`Share by borough, ${shareName}`}
          intro="Each borough's part of the homes started."
          table={partsTable(shareParts)}
          source={production}
          asOf={`${shareName}. ${asOf}`}
          asOfShort={asOfShort}
        >
          <Doughnut parts={shareParts} label={`Homes started by borough, ${shareName}`} />
        </Figure>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Figure
          title={`Homes started by borough, ${fiveName}`}
          intro={`The ${countWord(before.length)} fiscal years before the pledge together: ${homesWord(fiveTotal)}.`}
          notes={
            hasTargets ? (
              <p>
                Each borough&apos;s 2030 affordable target adds up the <Definition term="district_target">2030 targets</Definition> of its community
                districts in the Fair Housing Growth Strategy. The report counts progress as homes finished from January 1, 2026 to December 31,
                2030, so the bars, which count homes started before the pledge, show past building beside each target, not progress toward it.
              </p>
            ) : (
              <p>
                The Fair Housing Growth Strategy sets a 2030 target for every community district. Those targets join this chart and the district
                table once they are entered from the city&apos;s report.
              </p>
            )
          }
          table={{
            columns: ["Borough", "Homes started", "Share", ...(hasTargets ? ["2030 affordable target"] : [])],
            rows: fiveBars.map((b, i) => [
              b.name,
              homes(b.homes),
              shareText(fiveShares[i], b.homes),
              ...(hasTargets ? [homes(boroughTargets.get(Number(b.key)) ?? 0)] : []),
            ]),
          }}
          source={hasTargets ? [production, fhgs] : production}
          asOf={hasTargets ? `${asOf} 2030 targets as published in October 2026.` : asOf}
          asOfShort={hasTargets ? `${asOfShort}; targets October 2026` : asOfShort}
        >
          <RankedBars bars={fiveBars.map((b) => ({ ...b, detail: targetText(Number(b.key)) }))} label={`Homes started by borough, ${fiveName}`} />
        </Figure>
        <Figure
          title={`All new homes permitted by borough, ${fiscalYearLabel(permitYear)} so far`}
          intro={`Every new home in a new building that received its first building permit, market-rate included: ${homesWord(permitTotal)} so far.`}
          notes={
            <p>
              Permits show where building is headed. Most of these homes are not income-restricted, and none counts toward the pledge until an
              income-restricted project starts. A building found in more than one source counts once.
            </p>
          }
          table={{
            columns: ["Borough", "Homes permitted", "New buildings", "Share"],
            rows: permitRows.map((r, i) => [permitBars[i].name, homes(r.homes), homes(r.jobs), shareText(permitShares[i], r.homes)]),
          }}
          source={permitSources}
          asOf={`${permitsAsOfShort}, the latest permit date in the data.`}
          asOfShort={permitsAsOfShort}
          accent="neutral"
        >
          <RankedBars bars={permitBars} label={`All new homes permitted by borough, ${fiscalYearLabel(permitYear)} so far`} />
        </Figure>
      </div>
    </section>
  );
}

type Column = { sort: DistrictSort; label: string; numeric: boolean };

function districtColumns(window: string, hasTargets: boolean, hasPledgeData: boolean): Column[] {
  return [
    { sort: "district", label: "Community district", numeric: false },
    ...(hasPledgeData ? [{ sort: "since_pledge" as const, label: "Started since the pledge began", numeric: true }] : []),
    { sort: "last_five", label: `Started in ${window}`, numeric: true },
    { sort: "construction", label: "Under construction now", numeric: true },
    { sort: "review", label: "In projects not yet started", numeric: true },
    ...(hasTargets
      ? [
          { sort: "target_total" as const, label: "2030 target: all new homes", numeric: true },
          { sort: "target" as const, label: "2030 target: affordable", numeric: true },
        ]
      : []),
  ];
}

async function Districts({ searchParams }: Pick<PageProps<"/neighborhoods">, "searchParams">) {
  const { sort, descending } = parseDistrictSort(await searchParams);
  const [districts, progress, sources] = await Promise.all([getDistricts(), getProgress(), getSources()]);
  if (districts.length === 0) return null;
  const hasTargets = districts.some((d) => d.targetAffordable2030 != null);
  const first = districts[0].lastFiveFirstFiscalYear;
  const last = districts[0].lastFiveLastFiscalYear;
  const window = first != null && last != null ? fiscalYearsLabel(first, last) : "the five years before the pledge";
  // Until the production data reach the pledge, every district would show zero started since it
  // began; the column waits for the data instead.
  const hasPledgeData = progress?.dataThrough != null && progress.dataThrough >= progress.pledgeFirstDay;
  const release = nextQuarterlyRelease(progress?.dataThrough, progress?.dataPublishedOn);
  const columns = districtColumns(window, hasTargets, hasPledgeData);
  const rows = sortDistricts(districts, sort, descending);
  const half = districtsForHalf(districts.map((d) => d.startedHomesLastFiveYears));
  const fastTrack = districts.filter((d) => d.fastTrack);
  const sourceList = [
    info(sources, "hpd_production_buildings", "Affordable Housing Production by Building"),
    info(sources, "landuse_projects", "Zoning Application Portal projects"),
    info(sources, "review_projects", "City Environmental Quality Review projects"),
    info(sources, "fast_track_announcement", "Affordable Housing Fast Track districts announcement"),
    ...(hasTargets ? [info(sources, "fair_housing_growth_strategy", "Fair Housing Growth Strategy final report (October 2026)")] : []),
  ];
  const startsAsOf = progress?.dataThrough ? `Starts through ${date(progress.dataThrough)}` : "Not yet published";
  const asOf = hasTargets ? `${startsAsOf}; 2030 targets as published in October 2026` : startsAsOf;
  const mapDistricts: MapDistrict[] = districts.map((d) => ({
    communityDistrict: d.communityDistrict,
    borough: d.borough,
    fastTrack: d.fastTrack,
    homes: d.startedHomesLastFiveYears,
  }));
  const legend = mapLegend(mapDistricts);
  const mapSources = [
    info(sources, "hpd_production_buildings", "Affordable Housing Production by Building"),
    info(sources, "community_districts", "Community Districts"),
    info(sources, "fast_track_announcement", "Affordable Housing Fast Track districts announcement"),
  ];
  const fastTrackTarget = fastTrack.reduce((sum, d) => sum + (d.targetAffordable2030 ?? 0), 0);
  const fastTrackStarted = fastTrack.reduce((sum, d) => sum + d.startedHomesLastFiveYears, 0);

  const header = (column: Column) => {
    const active = column.sort === sort;
    const nextDescending = active ? !descending : column.sort !== "district";
    const href = `/neighborhoods?sort=${column.sort}&dir=${nextDescending ? "desc" : "asc"}#districts`;
    return (
      <th
        key={column.sort}
        scope="col"
        aria-sort={active ? (descending ? "descending" : "ascending") : undefined}
        className={`border-b border-axis px-2 py-2 align-bottom font-semibold ${column.numeric ? "text-right" : "text-left"}`}
      >
        <Link href={href} scroll={false} className="text-ink no-underline hover:underline">
          {column.label}
          {active && <span aria-hidden="true">{descending ? " ↓" : " ↑"}</span>}
        </Link>
      </th>
    );
  };

  return (
    <section id="districts" aria-labelledby="districts-title" className="flex flex-col gap-4">
      <h2 id="districts-title" className="text-lg font-semibold tracking-tight">
        Community districts
      </h2>
      <Figure
        title={`Homes started by community district, ${window}`}
        intro={
          <>
            Darker districts started more income-restricted homes. The 12 <Definition term="fast_track">Fast Track districts</Definition> are
            outlined. Choose a district to go to its row in the table below.
          </>
        }
        legend={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {legend.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block size-3 rounded-sm ring-1 ring-grid" style={{ background: l.fill }} />
                {l.label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block size-3 rounded-sm border-2 border-ink" />
              Fast Track district
            </span>
          </span>
        }
        notes={
          <p>
            Homes are counted at their start, under the counting rules that count toward the pledge, in the community district the housing
            agency lists for the project&apos;s buildings. The shades split the districts that started any homes into five groups of about equal size. Shapes are simplified
            for the screen; parks, airports and other areas outside the 59 districts are left blank.
          </p>
        }
        table={{
          columns: ["Homes started", "Districts"],
          rows: legend.map((l) => [l.label, String(l.count)]),
        }}
        source={mapSources}
        asOf={`${startsAsOf}.`}
        asOfShort={`${startsAsOf}.`}
      >
        <div className="mx-auto w-full max-w-[760px]">
          <DistrictMap districts={mapDistricts} period={window} />
        </div>
      </Figure>
      <Card className="flex flex-col gap-4 p-5 sm:p-6">
        <p className="text-sm leading-relaxed sm:text-base">
          {half != null && (
            <>
              Half of the income-restricted homes started in {window} were in <span className="font-semibold">{half}</span> of the{" "}
              {districts.length} community districts.{" "}
            </>
          )}
          Of the {districts.length}, {fastTrack.length} are <Definition term="fast_track">Fast Track districts</Definition>, marked below.{" "}
          {hasTargets && (
            <>
              Their <Definition term="district_target">2030 affordable targets</Definition> add up to{" "}
              <span className="font-semibold">{homesWord(fastTrackTarget)}</span>; in {window} they started{" "}
              <span className="font-semibold">{homesWord(fastTrackStarted)}</span>.{" "}
            </>
          )}
          Choose a
          column heading to sort.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm tabular-nums">
            <thead>
              <tr>{columns.map(header)}</tr>
            </thead>
            <tbody>
              {rows.map((d: DistrictRow) => (
                <tr key={d.communityDistrict} id={`cd-${d.communityDistrict}`} className="scroll-mt-24 border-b border-grid">
                  <th scope="row" className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
                    {districtLabel(d.communityDistrict, d.borough)} {d.fastTrack && <Pill tone="brand">Fast Track</Pill>}
                  </th>
                  {hasPledgeData && <td className="px-2 py-1.5 text-right">{homes(d.startedHomesSincePledge)}</td>}
                  <td className="px-2 py-1.5 text-right">{homes(d.startedHomesLastFiveYears)}</td>
                  <td className="px-2 py-1.5 text-right">{homes(d.homesUnderConstruction)}</td>
                  <td className="px-2 py-1.5 text-right">{homes(d.candidateHomesInReview)}</td>
                  {hasTargets && <td className="px-2 py-1.5 text-right">{d.targetTotal2030 != null ? homes(d.targetTotal2030) : ""}</td>}
                  {hasTargets && <td className="px-2 py-1.5 text-right">{d.targetAffordable2030 != null ? homes(d.targetAffordable2030) : ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <CardFooter inset="5">
          <SourceNote source={sourceList} asOf={asOf} />
          <Tray>
            <p>
              Started homes count under the rules that count toward the pledge, by the project&apos;s start date. {window} are the five fiscal years
              before the pledge began.
            </p>
            <p>
              Under construction counts homes in buildings whose construction stage is open today. In projects not yet started counts the homes in{" "}
              <Definition term="candidate">candidate projects</Definition> now in early review, land use review or pre-development, some of them{" "}
              <Definition term="estimated">estimated</Definition> from the project&apos;s size.
            </p>
            {!hasPledgeData && progress && (
              <p>
                A column of homes started since {date(progress.pledgeFirstDay)} joins this table once the housing agency publishes pledge-year data
                {release ? `, expected ${date(release.expectedOn)}` : ""}.
              </p>
            )}
            {hasTargets && (
              <p>
                The 2030 targets come from the Fair Housing Growth Strategy final report, October 2026, pages 52 to 57. The report counts a
                district&apos;s progress as new homes finished from January 1, 2026 to December 31, 2030, minus homes lost, and a quarter of each
                target is to be affordable. The columns before them count income-restricted homes started, by fiscal year, so they show past building
                beside the targets, not progress toward them.
              </p>
            )}
            {!hasTargets && (
              <p>The Fair Housing Growth Strategy&apos;s 2030 district targets join this table once they are entered from the city&apos;s report.</p>
            )}
            <SourceLine source={sourceList} asOf={`${asOf}.`} />
          </Tray>
        </CardFooter>
      </Card>
    </section>
  );
}
