"use client";

// The main links, with the current screen marked for sight and for screen readers.

import Link from "next/link";
import { usePathname } from "next/navigation";

export const LINKS = [
  { href: "/", label: "Scoreboard" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/bottlenecks", label: "Bottlenecks" },
  { href: "/reforms", label: "Reforms" },
  { href: "/projects", label: "Projects" },
  { href: "/neighborhoods", label: "Neighborhoods" },
  { href: "/methodology", label: "Methodology and Sources" },
] as const;

function isCurrent(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLinks({ variant }: { variant: "bar" | "menu" }) {
  const pathname = usePathname() ?? "/";
  return (
    <ul className={variant === "bar" ? "flex gap-1 text-sm font-medium" : "flex flex-col text-base"}>
      {LINKS.map((link) => {
        const current = isCurrent(pathname, link.href);
        const style =
          variant === "bar"
            ? current
              ? "bg-white/15 text-white"
              : "text-white/75 hover:bg-white/10 hover:text-white"
            : current
              ? "bg-brand-wash font-semibold text-ink"
              : "text-ink hover:bg-page";
        return (
          <li key={link.href}>
            <Link
              href={link.href}
              aria-current={current ? "page" : undefined}
              className={`block rounded-md px-3 no-underline ${variant === "bar" ? "py-2" : "py-3"} ${style}`}
            >
              {link.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
