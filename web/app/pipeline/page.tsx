import type { Metadata } from "next";
import { Definition } from "@/components/Definition";
import { Key } from "@/components/Figure";
import { Card, Pill } from "@/components/Card";
import { SourceLine, SourceNote, type SourceInfo } from "@/components/SourceLine";
import { Tray } from "@/components/Tray";
import { StageConveyor } from "@/components/StageConveyor";
import { date, duration, homes } from "@/lib/format";
import { stageLabel } from "@/lib/labels";
import { getBottlenecks, getPipeline, getSources } from "@/lib/queries";
import { pipelineStages } from "@/lib/shape";
import { pageTitle } from "@/lib/site";

export const metadata: Metadata = { title: pageTitle("Pipeline") };

const SOURCE_KEYS = ["hpd_production_buildings", "dob_now_filings", "landuse_projects", "lottery_buildings"];

export default async function PipelinePage() {
  const [{ rows, asOf }, sources, { flags }] = await Promise.all([getPipeline(), getSources(), getBottlenecks()]);
  const flagged = flags.filter((f) => f.isFlagged).map((f) => f.stage);
  const stages = pipelineStages(rows);
  const sourceList: SourceInfo[] = SOURCE_KEYS.flatMap((key) => {
    const s = sources[key];
    return s ? [{ name: s.name, publisher: s.publisher, url: s.url }] : [];
  });
  const production = sources.hpd_production_buildings;

  return (
    <main className="flex flex-col gap-5 lg:gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">What is in the pipeline now</h1>
        <p className="mt-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          Homes in each stage, from public project records. Projects move through the stages in order; the waiting times show where homes pile up.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
            <Key swatch="bg-city">
              <Definition term="city_financed">City-financed</Definition>
            </Key>
            <Key swatch="bg-required">
              <Definition term="required_share">Required share</Definition>
            </Key>
            <Key swatch="hatch-city">Estimated homes</Key>
          </p>
          {asOf && <Pill tone="brand">Stages as of {date(asOf)}</Pill>}
        </div>
      </section>

      {stages.length === 0 ? (
        <p className="text-ink-2">The pipeline has not been measured yet.</p>
      ) : (
        <StageConveyor stages={stages} flagged={flagged} />
      )}

      <Card aria-labelledby="about-numbers" className="flex flex-col gap-2 p-4 text-sm leading-relaxed sm:p-6">
        <h2 id="about-numbers" className="text-base font-semibold">
          About these numbers
        </h2>
        <SourceNote source={sourceList} asOf={asOf ? `Stages as of ${date(asOf)}.` : "Not yet measured."} />
        <Tray label="Notes and numbers">
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>
              &quot;<Definition term="estimated">Estimated</Definition>&quot; means the project has not stated its homes yet; they are estimated from its
              size. Lease-up dates are estimated until the day a lottery fills is recorded.
            </li>
            <li>Permitting runs alongside other stages, so its homes are also counted there.</li>
            <li>
              &quot;Half have waited more than&quot; is the middle wait of the projects in the stage now. The usual wait is how long 8 in 10
              past projects took to move on, from projects that have left the stage since 2014; &quot;homes past the usual wait&quot; have waited
              longer than that.
            </li>
            {production?.dataThrough && (
              <li>
                A project that started after {date(production.dataThrough)} can still show in an earlier stage until the next production data
                release.
              </li>
            )}
            </ul>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left tabular-nums">
              <thead>
                <tr>
                  {["Stage", "Homes", "Projects", "Estimated homes", "Half have waited more than", "Usual wait (8 in 10 moved on within)", "Homes past the usual wait"].map(
                    (c) => (
                      <th key={c} scope="col" className="border-b border-axis px-2 py-1.5 font-semibold whitespace-nowrap">
                        {c}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {stages.map((s) => (
                  <tr key={s.stage} className="border-b border-grid">
                    <td className="px-2 py-1.5 whitespace-nowrap">{stageLabel(s.stage)}</td>
                    <td className="px-2 py-1.5">{homes(s.homes)}</td>
                    <td className="px-2 py-1.5">{homes(s.projects)}</td>
                    <td className="px-2 py-1.5">{homes(s.estimatedHomes)}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{s.medianDays != null ? duration(s.medianDays) : "not measured"}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{s.p80Days != null ? duration(s.p80Days) : "not measured"}</td>
                    <td className="px-2 py-1.5">{homes(s.homesPast)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SourceLine source={sourceList} asOf={asOf ? `Stages as of ${date(asOf)}.` : "Not yet measured."} />
        </Tray>
      </Card>
    </main>
  );
}
