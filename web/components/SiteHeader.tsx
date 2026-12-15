// The home mark and the screens built so far, on the left of a near-black bar. On a phone the links fold
// into a menu that needs no script. The site's name is the Scoreboard's heading, not repeated here.

import Link from "next/link";
import { NavLinks } from "@/components/NavLinks";
import { PAGE_WIDTH } from "@/lib/layout";
import { SITE_NAME } from "@/lib/site";

function HouseMark() {
  return (
    <span aria-hidden="true" className="grid size-8 place-items-center rounded-md bg-city">
      <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-white" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v9.5h13V10" />
        <path d="M10 19.5v-5h4v5" />
      </svg>
    </span>
  );
}

export function SiteHeader() {
  return (
    <header className="bg-brand text-white shadow-sm">
      <div className={`${PAGE_WIDTH} flex items-center gap-4 py-3 md:gap-6`}>
        <Link href="/" aria-label={`${SITE_NAME}: Scoreboard`} title={SITE_NAME} className="shrink-0 rounded-md">
          <HouseMark />
        </Link>
        <nav aria-label="Main" className="hidden md:block">
          <NavLinks variant="bar" />
        </nav>
        <details className="relative md:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-md border border-white/30 px-3 text-sm font-medium text-white">
            Menu
          </summary>
          <nav aria-label="Main" className="absolute left-0 z-20 mt-2 w-56 rounded-lg border border-grid bg-surface p-2 shadow-lg">
            <NavLinks variant="menu" />
          </nav>
        </details>
      </div>
    </header>
  );
}
