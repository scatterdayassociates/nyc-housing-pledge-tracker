// Secondary text folded away inside a card until asked for: notes, explanations, full citations
// and the numbers behind a chart. A native <details>, so it needs no script and opens by keyboard.

import type { ReactNode } from "react";

export function Tray({
  label = "Details",
  tone = "light",
  children,
}: {
  label?: string;
  tone?: "light" | "dark";
  children: ReactNode;
}) {
  const dark = tone === "dark";
  return (
    <details className={`tray group/tray border-t pt-2 text-sm ${dark ? "border-white/15" : "border-grid"}`}>
      <summary
        className={`flex min-h-9 cursor-pointer list-none items-center gap-1.5 font-medium ${dark ? "text-white/85 hover:text-white" : "text-accent-ink"}`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="size-4 shrink-0 transition-transform group-open/tray:rotate-90"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 3.5 10.5 8 6 12.5" />
        </svg>
        {label}
      </summary>
      <div className={`mt-2 mb-1 flex flex-col gap-3 leading-relaxed ${dark ? "text-white/90" : ""}`}>{children}</div>
    </details>
  );
}
