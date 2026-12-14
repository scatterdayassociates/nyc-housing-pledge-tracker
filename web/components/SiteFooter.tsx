// The data's as-of date and the last pipeline run, on every page.

import Link from "next/link";
import { date } from "@/lib/format";
import { PAGE_WIDTH } from "@/lib/layout";
import { getSources } from "@/lib/queries";

export async function SiteFooter() {
  const sources = await getSources();
  const production = sources.hpd_production_buildings;
  const run = sources.pipeline;
  return (
    <footer className="mt-12 border-t border-grid bg-surface">
      <div className={`${PAGE_WIDTH} flex flex-col gap-2 py-6 text-sm text-ink-2`}>
        <p>
          Project data from the Department of Housing Preservation and Development and other city open data
          {production?.dataThrough ? `, through ${date(production.dataThrough)}` : ""}.
          {run?.retrievedOn ? ` Last updated ${date(run.retrievedOn)}.` : " Not yet updated."}
        </p>
        <p>
          <Link href="/methodology" className="underline underline-offset-2">
            Methodology and Sources
          </Link>
        </p>
      </div>
    </footer>
  );
}
