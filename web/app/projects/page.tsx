import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { Card, CARD, edgeStyle } from "@/components/Card";
import { Definition } from "@/components/Definition";
import { Key } from "@/components/Figure";
import { MiniAxis, MiniTimeline } from "@/components/MiniTimeline";
import { SourceLine, type SourceInfo } from "@/components/SourceLine";
import { date, duration, homes, monthYear } from "@/lib/format";
import { BOROUGHS, channelLabel, districtLabel, gradeLabel } from "@/lib/labels";
import { displayName } from "@/lib/names";
import { pageTitle } from "@/lib/site";
import { getProjectList, getSources, type ProjectListItem } from "@/lib/queries";
import { miniTimeline, pageCount, parseProjectFilters, projectFiltersQuery, type ProjectFilters, type TimeAxis } from "@/lib/shape";

export const metadata: Metadata = { title: pageTitle("Project timelines") };

const AXIS_START = 2010;

export default function ProjectsPage(props: PageProps<"/projects">) {
  return (
    <main className="flex flex-col gap-5 lg:gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Project timelines</h1>
        <p className="mt-2 text-base leading-relaxed text-ink-2 sm:mt-4 sm:text-lg">
          Every new construction project in the record, from its first public trace to its start and finish. Choose a project to see each
          stage and the record behind every date.
        </p>
      </section>
      <Suspense fallback={<p className="text-ink-2">Loading projects</p>}>
        <ProjectResults searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function ProjectResults({ searchParams }: Pick<PageProps<"/projects">, "searchParams">) {
  const filters = parseProjectFilters(await searchParams);
  const [list, sources] = await Promise.all([getProjectList(filters), getSources()]);
  const asOf = list.asOf ?? sources.pipeline?.retrievedOn ?? null;
  const axis: TimeAxis = { start: AXIS_START, end: asOf ? Number(asOf.slice(0, 4)) + 1 : 2027 };
  const pages = pageCount(list.total);
  const sourceList: SourceInfo[] = ["hpd_production_buildings", "dob_now_filings", "landuse_projects", "review_projects"].flatMap((key) => {
    const s = sources[key];
    return s ? [{ name: s.name, publisher: s.publisher, url: s.url }] : [];
  });
  const firstShown = list.total === 0 ? 0 : (filters.page - 1) * 50 + 1;
  const lastShown = Math.min(list.total, filters.page * 50);

  return (
    <>
      <p className="text-sm leading-relaxed">
        {homes(list.allProjects)} projects
        {list.firstStart ? ` with starts from ${monthYear(list.firstStart)} on` : ""}, including {homes(list.candidates)}{" "}
        <Definition term="candidate">candidate projects</Definition> that have not started.
      </p>

      <FilterForm filters={filters} />

      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <p aria-live="polite">
          {list.total === 0 ? "No projects match these filters." : `Showing ${homes(firstShown)} to ${homes(lastShown)} of ${homes(list.total)}`}
        </p>
        {list.total > 0 && (
          <p className="text-ink-2">
            Page {homes(filters.page)} of {homes(pages)}
          </p>
        )}
      </div>

      {list.total > 0 && (
        <Card aria-label="Projects" className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,2.2fr)_5rem_8.5rem_minmax(0,2fr)] gap-4 border-b border-grid bg-page/60 px-4 py-2.5 text-xs font-semibold tracking-wider text-ink-2 uppercase md:grid">
            <span>Project</span>
            <span className="text-right">Homes</span>
            <span>Started</span>
            <MiniAxis start={axis.start} end={axis.end} />
          </div>
          <ol>
            {list.items.map((item) => (
              <ProjectRow key={item.projectId} item={item} axis={axis} asOf={asOf ?? "2026-12-31"} />
            ))}
          </ol>
          <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-grid px-4 py-2 text-xs text-ink-2">
            <Key swatch="hatch-city">Before the start, from the first public record (records before {axis.start} begin at the left edge)</Key>
            <Key swatch="bg-city">After the start (blue city-financed, orange required share)</Key>
          </p>
        </Card>
      )}

      {pages > 1 && <Pagination filters={filters} pages={pages} />}

      <SourceLine source={sourceList} asOf={asOf ? `Records as of ${date(asOf)}.` : "Not yet loaded."} />
    </>
  );
}

function ProjectRow({ item, axis, asOf }: { item: ProjectListItem; axis: TimeAxis; asOf: string }) {
  const name = displayName(item.projectName);
  const address = item.address ? displayName(item.address) : null;
  const segments = miniTimeline(item, asOf, axis);
  const homesText =
    item.projectHomes == null ? "not stated" : `${homes(item.projectHomes)}${item.homesAreEstimated ? " (estimated)" : ""}`;
  const details = [
    districtLabel(item.communityDistrict, item.borough),
    channelLabel(item.channel),
    item.isCandidate ? "candidate project" : null,
    item.realClockDays != null ? `real clock ${duration(item.realClockDays)}${item.realClockOpen ? " so far" : ""}` : null,
  ].filter(Boolean);
  const timelineLabel = item.started
    ? `First public record ${item.firstTrace ? date(item.firstTrace) : "not known"}, started ${date(item.started)}, ${
        item.finished ? `finished ${date(item.finished)}` : "not finished yet"
      }`
    : `First public record ${item.firstTrace ? date(item.firstTrace) : "not known"}, not started`;
  return (
    <li className="grid gap-x-4 gap-y-1.5 border-b border-grid px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,2.2fr)_5rem_8.5rem_minmax(0,2fr)] md:items-center">
      <div className="min-w-0">
        <Link href={`/projects/${item.projectId}`} className="font-medium underline-offset-2 hover:underline">
          {name}
        </Link>
        {address && address !== name && <span className="block truncate text-sm text-ink-2">{address}</span>}
        <span className="block text-xs text-ink-2">{details.join(", ")}</span>
      </div>
      <p className="text-sm md:text-right md:tabular-nums">
        <span className="md:hidden">Homes: </span>
        {homesText}
      </p>
      <p className="text-sm">
        <span className="md:hidden">Started: </span>
        {item.started ? date(item.started) : "not started"}
      </p>
      <div className="flex flex-col gap-1 pt-1 md:pt-0">
        <MiniTimeline segments={segments} channel={item.channel} label={timelineLabel} />
        <div className="md:hidden">
          <MiniAxis start={axis.start} end={axis.end} every={8} />
        </div>
      </div>
    </li>
  );
}

function Select({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: string;
  options: [string, string][];
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <select name={name} defaultValue={value} className="min-h-11 rounded border border-axis bg-surface px-2">
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function FilterForm({ filters }: { filters: ProjectFilters }) {
  const any = projectFiltersQuery({ ...filters, page: 1, sort: "newest" }) !== "";
  return (
    <details open={any} className={CARD} style={edgeStyle("brand")}>
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">
        {any ? "Filters" : "Filter and search: borough, channel, path, data quality, status"}
      </summary>
      <Form action="/projects" className="grid gap-3 border-t border-grid p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Name or address</span>
          <input
            type="search"
            name="q"
            defaultValue={filters.q}
            className="min-h-11 rounded border border-axis bg-surface px-2"
            autoComplete="off"
          />
        </label>
        <Select
          name="borough"
          label="Borough"
          value={filters.borough ? String(filters.borough) : ""}
          options={[["", "All boroughs"], ...Object.entries(BOROUGHS).map(([k, v]) => [k, v] as [string, string])]}
        />
        <Select
          name="channel"
          label="Channel"
          value={filters.channel ?? ""}
          options={[
            ["", "Both channels"],
            ["city_financed", "City-financed"],
            ["required_share", "Required share"],
          ]}
        />
        <Select
          name="path"
          label="Path"
          value={filters.path ?? ""}
          options={[
            ["", "All paths"],
            ["rezoning", "Rezoning"],
            ["as_of_right", "As-of-right"],
            ["unknown", "Not known"],
          ]}
        />
        <Select
          name="grade"
          label="Data quality"
          value={filters.grade ?? ""}
          options={[["", "All grades"], ["A", gradeLabel("A")], ["B", gradeLabel("B")], ["C", gradeLabel("C")], ["none", gradeLabel(null)]]}
        />
        <Select
          name="status"
          label="Status"
          value={filters.status ?? ""}
          options={[
            ["", "Any status"],
            ["started", "Started"],
            ["finished", "Finished"],
            ["candidate", "Not started (candidate)"],
          ]}
        />
        <Select
          name="sort"
          label="Sort"
          value={filters.sort}
          options={[
            ["newest", "Newest first"],
            ["homes", "Most homes"],
            ["clock", "Longest real clock"],
          ]}
        />
        <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-4">
          <button type="submit" className="min-h-11 rounded bg-ink px-4 text-sm font-semibold text-surface">
            Show projects
          </button>
          {any && (
            <Link href="/projects" className="text-sm underline underline-offset-2">
              Clear filters
            </Link>
          )}
        </div>
        <p className="text-xs text-ink-2 sm:col-span-2 lg:col-span-4">
          <Definition term="quality_grade">Data quality grades</Definition>, <Definition term="rezoning">rezoning</Definition> and{" "}
          <Definition term="as_of_right">as-of-right</Definition> explained. &quot;Newest first&quot; sorts by start date; projects not started come
          after, newest first public record first.
        </p>
      </Form>
    </details>
  );
}

function Pagination({ filters, pages }: { filters: ProjectFilters; pages: number }) {
  const link = (page: number) => `/projects${projectFiltersQuery(filters, { page })}`;
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-4 text-sm">
      {filters.page > 1 ? (
        <Link href={link(filters.page - 1)} className="flex min-h-11 items-center rounded border border-axis bg-surface px-3">
          Previous page
        </Link>
      ) : (
        <span className="flex min-h-11 items-center px-3 text-ink-2">Previous page</span>
      )}
      <span>
        Page {homes(filters.page)} of {homes(pages)}
      </span>
      {filters.page < pages ? (
        <Link href={link(filters.page + 1)} className="flex min-h-11 items-center rounded border border-axis bg-surface px-3">
          Next page
        </Link>
      ) : (
        <span className="flex min-h-11 items-center px-3 text-ink-2">Next page</span>
      )}
    </nav>
  );
}

