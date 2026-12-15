"use client";

// A row of buttons that switches which period's content shows. Every period's content is drawn
// on the server and sent with the page; the switch only shows one and hides the rest.

import { useState, type ReactNode } from "react";

export type Period = { key: string; label: string; note?: string; disabled?: boolean; content: ReactNode };

export function PeriodSwitch({ periods, initial, label }: { periods: Period[]; initial: string; label: string }) {
  const [current, setCurrent] = useState(initial);
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {periods.map((p) => {
          const on = p.key === current;
          return (
            <button
              key={p.key}
              type="button"
              aria-pressed={on}
              disabled={p.disabled}
              onClick={() => setCurrent(p.key)}
              className={`rounded-md px-3 py-1.5 text-left text-sm font-medium ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                on
                  ? "bg-brand text-white ring-brand"
                  : p.disabled
                    ? "cursor-not-allowed bg-page text-ink-2 ring-grid"
                    : "bg-surface text-ink ring-axis hover:bg-brand-wash"
              }`}
            >
              {p.label}
              {p.note && <span className={`block text-xs font-normal ${on ? "text-white/80" : "text-ink-2"}`}>{p.note}</span>}
            </button>
          );
        })}
      </div>
      {periods.map((p) => (
        <div key={p.key} hidden={p.key !== current}>
          {p.content}
        </div>
      ))}
    </div>
  );
}
