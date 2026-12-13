// Site name and the screens built so far. On a phone the links fold into a menu that needs no script.

import Link from "next/link";

const LINKS = [
  { href: "/", label: "Scoreboard" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/projects", label: "Projects" },
  { href: "/how-we-count", label: "How We Count" },
] as const;

export function SiteHeader() {
  return (
    <header className="border-b border-grid bg-surface">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="text-base font-semibold tracking-tight text-ink no-underline">
          Housing Pledge Tracker
        </Link>
        <nav aria-label="Main" className="hidden sm:block">
          <ul className="flex gap-1 text-sm">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="rounded px-3 py-2 text-ink no-underline hover:bg-page">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <details className="relative sm:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center rounded border border-axis px-3 text-sm font-medium">
            Menu
          </summary>
          <nav aria-label="Main" className="absolute right-0 z-20 mt-2 w-56 rounded-lg border border-grid bg-surface p-2 shadow-lg">
            <ul className="flex flex-col text-base">
              {LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="block rounded px-3 py-3 text-ink no-underline hover:bg-page">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </details>
      </div>
    </header>
  );
}
