import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { BestGuessMarker } from "@/components/BestGuessMarker";
import { Card, Pill } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Figure, Key } from "@/components/Figure";
import { publisherPrefix, SourceLine } from "@/components/SourceLine";
import { Swimlane } from "@/components/Swimlane";
import { Tray } from "@/components/Tray";
import { date, duration, durationRange, homes } from "@/lib/format";
import {
  channelTitle,
  confidenceLabel,
  countsLabel,
  districtLabel,
  gradeLabel,
  isBestGuess,
  milestoneLabel,
  pathLabel,
  stageLabel,
} from "@/lib/labels";
import { displayName } from "@/lib/names";
import { pageTitle } from "@/lib/site";
import { getProject, getTopProjectIds, type ProjectDetail } from "@/lib/queries";
import { swimlaneDomain, swimlaneGroups } from "@/lib/shape";

// The largest projects are built ahead of time; every other project page is built on its first
// visit and kept until the next pipeline run.
const PLACEHOLDER = "none";

export async function generateStaticParams() {
  const ids = await getTopProjectIds(100);
  return ids.length > 0 ? ids.map((id) => ({ id })) : [{ id: PLACEHOLDER }];
}

export async function generateMetadata(props: PageProps<"/projects/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const project = await getProject(id);
  return { title: pageTitle(project ? displayName(project.projectName) : "Project not found") };
}

export default function ProjectPage(props: PageProps<"/projects/[id]">) {
  return (
    <main className="flex flex-col gap-6">
      <p className="text-sm">
        <Link href="/projects" className="underline underline-offset-2">
          Projects
        </Link>
      </p>
      <Suspense fallback={<p className="text-ink-2">Loading project</p>}>
        <ProjectContent params={props.params} />
      </Suspense>
    </main>
  );
}

function clockRange(project: ProjectDetail, item: string): string | null {
  const rows = project.rows.filter((r) => r.kind === "stage" && r.item === item && r.days != null);
  if (rows.length === 0) return null;
  const days = rows.map((r) => r.days!);
  const open = rows.some((r) => r.isOpen);
  return `${durationRange(Math.min(...days), Math.max(...days))}${open ? " so far" : ""}`;
}

async function ProjectContent({ params }: Pick<PageProps<"/projects/[id]">, "params">) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();

  const asOf = project.asOf ?? "2026-12-31";
  const name = displayName(project.projectName);
  const buildings = new Map<string, string | null>();
  for (const row of project.rows) if (row.buildingId) buildings.set(row.buildingId, row.address);
  const groups = swimlaneGroups(project.rows, asOf).map((g) => ({
    ...g,
    title: g.key === "project" ? "Whole project" : g.address ? displayName(g.address) : "Building",
  }));
  const domain = swimlaneDomain(groups);
  const milestones = project.rows.filter((r) => r.kind === "milestone" && r.startsOn);
  const spans = groups.flatMap((g) => g.spans.map((s) => ({ ...s, where: g.title })));
  const official = clockRange(project, "official_clock");
  const real = clockRange(project, "real_clock");
  const homesText =
    project.projectHomes == null
      ? "Homes not stated"
      : `${project.homesAreEstimated ? "About " : ""}${homes(project.projectHomes)} homes${project.homesAreEstimated ? " (estimated)" : ""}`;
  const buildingText = buildings.size > 0 ? ` in ${buildings.size} ${buildings.size === 1 ? "building" : "buildings"}` : "";

  return (
    <>
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{name}</h1>
        <p className="text-lg">
          {homesText}
          {buildingText}, {districtLabel(project.communityDistrict, project.borough)}
        </p>
        {project.isCandidate && (
          <p className="text-sm text-ink-2">
            Not started yet: a <Definition term="candidate">candidate project</Definition>.
          </p>
        )}
      </section>

      <Card
        aria-label="Project facts"
        accent={project.channel === "required_share" ? "required" : project.channel === "city_financed" ? "city" : "neutral"}
        className="flex flex-col gap-4 p-5 sm:p-6"
      >
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3 xl:grid-cols-5">
          <Fact label={<Definition term="channel">Channel</Definition>}>{channelTitle(project.channel)}</Fact>
          <Fact label="Path">{pathLabel(project.path)}</Fact>
          <Fact label={<Definition term="quality_grade">Data quality</Definition>}>{gradeLabel(project.qualityGrade)}</Fact>
          {official && <Fact label={<Definition term="official_clock">Official clock</Definition>}>{official}</Fact>}
          {real && <Fact label={<Definition term="real_clock">Real clock</Definition>}>{real}</Fact>}
        </dl>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-2">
            <Definition term="counting_rule">Counting rule</Definition>:
          </span>
          <Pill tone="brand">
            {project.counts ? `${countsLabel(project.counts)}, ${confidenceLabel(project.confidence).toLowerCase()}` : "No rule assigned"}
          </Pill>
        </p>
        <Tray>
          <p>
            <span className="font-medium">Counting rule:</span> {project.program ?? "No rule assigned"}
            {project.counts && `. ${countsLabel(project.counts)}, ${confidenceLabel(project.confidence).toLowerCase()}.`}
          </p>
          {isBestGuess(project.confidence) && <BestGuessMarker confidence={project.confidence!} />}
          {project.projectName && (
            <p>
              <span className="font-medium">Listed in the source as:</span> &quot;{project.projectName}&quot;
            </p>
          )}
        </Tray>
      </Card>

      {domain && groups.length > 0 && (
        <Figure
          title="Timeline"
          legend={
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Key swatch={project.channel === "required_share" ? "bg-required" : "bg-city"}>Stage</Key>
              <Key swatch={project.channel === "required_share" ? "hatch-required" : "hatch-city"}>Estimated stage</Key>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-ink" /> Milestone
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block size-2.5 rounded-full border-2 border-ink" /> Estimated milestone
              </span>
            </span>
          }
          table={{
            columns: ["Where", "Stage", "From", "To", "Length"],
            rows: spans.map((s) => [
              s.where,
              `${stageLabel(s.lane)}${s.estimated ? " (estimated)" : ""}`,
              date(s.start),
              s.open ? "still under way" : date(s.end),
              duration(Math.max(0, Math.round((Date.parse(s.end) - Date.parse(s.start)) / 86_400_000))),
            ]),
          }}
          source={{ name: "the records listed under Key dates" }}
          asOf={`Records as of ${date(asOf)}. Open stages run to that day.`}
          asOfShort={`Records as of ${date(asOf)}`}
          accent={project.channel === "required_share" ? "required" : "city"}
        >
          <Swimlane groups={groups} domain={domain} channel={project.channel ?? "city_financed"} />
        </Figure>
      )}

      <Card aria-labelledby="dates" className="flex flex-col gap-3 p-4 sm:p-6">
        <h2 id="dates" className="text-lg font-semibold tracking-tight">
          Key dates
        </h2>
        {milestones.length === 0 ? (
          <p className="text-sm text-ink-2">No dated records yet.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-grid text-sm">
            {milestones.map((m, i) => (
              <li key={`${m.item}-${m.buildingId}-${i}`} className="grid gap-1 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,14rem)] sm:gap-4">
                <span className="font-medium tabular-nums">{date(m.startsOn!)}</span>
                <span>
                  {milestoneLabel(m.item)}
                  {m.isEstimated && <span className="text-ink-2"> (estimated)</span>}
                  <span className="block text-xs text-ink-2">
                    {m.sourceUrl && m.sourceName ? (
                      <>
                        Source:{" "}
                        <a href={m.sourceUrl} className="underline underline-offset-2">
                          {publisherPrefix(m.sourcePublisher, m.sourceName)}
                          {m.sourceName}
                        </a>
                      </>
                    ) : m.sourceName ? (
                      `Source: ${publisherPrefix(m.sourcePublisher, m.sourceName)}${m.sourceName}`
                    ) : m.isEstimated ? (
                      "Estimated by this tracker; the source does not give this date."
                    ) : (
                      "Derived by this tracker from the dates above."
                    )}
                  </span>
                </span>
                <span className="text-ink-2">{m.address ? displayName(m.address) : "Whole project"}</span>
              </li>
            ))}
          </ol>
        )}
        <SourceLine source={{ name: "each record linked above" }} asOf={`Records as of ${date(asOf)}.`} />
      </Card>
    </>
  );
}

/** One project fact: a small label over its value. */
function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wider text-ink-2 uppercase">{label}</dt>
      <dd className="mt-1 text-base font-semibold">{children}</dd>
    </div>
  );
}
