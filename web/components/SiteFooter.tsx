// The data's as-of date and the last successful pipeline run, on every page. The run's time is
// when the mart views were last refreshed, which happens only after the totals check passes.

import Link from "next/link";
import { date, dateTime } from "@/lib/format";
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
          {run?.retrievedAt ? ` Last updated ${dateTime(run.retrievedAt)} Eastern time.` : " Not yet updated."}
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
