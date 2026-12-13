// The data's as-of date and the last pipeline run, on every page.

import Link from "next/link";
import { date } from "@/lib/format";
import { getSources } from "@/lib/queries";

export async function SiteFooter() {
  const sources = await getSources();
  const production = sources.hpd_production_buildings;
  const run = sources.pipeline;
  return (
    <footer className="mt-12 border-t border-grid bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-ink-2 sm:px-6">
        <p>
          Project data from the Department of Housing Preservation and Development and other city open data
          {production?.dataThrough ? `, through ${date(production.dataThrough)}` : ""}.
          {run?.retrievedOn ? ` Last updated ${date(run.retrievedOn)}.` : " Not yet updated."}
        </p>
        <p>
          <Link href="/how-we-count" className="underline underline-offset-2">
            How We Count
          </Link>
        </p>
      </div>
    </footer>
  );
}
