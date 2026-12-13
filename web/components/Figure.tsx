// Every chart sits in one of these: a title, the chart, a "Show the numbers" table with the same
// data, and the source with its as-of date. Nothing on the page depends on the chart alone.

import type { ReactNode } from "react";
import { SourceLine, type SourceInfo } from "@/components/SourceLine";

export type FigureTable = { columns: string[]; rows: string[][] };

export function Figure({
  title,
  intro,
  legend,
  children,
  notes,
  table,
  source,
  asOf,
}: {
  title: string;
  intro?: ReactNode;
  legend?: ReactNode;
  children: ReactNode;
  notes?: ReactNode;
  table: FigureTable;
  source: SourceInfo | SourceInfo[];
  asOf: string;
}) {
  return (
    <figure className="flex flex-col gap-3 rounded-lg border border-grid bg-surface p-4 sm:p-6">
      <figcaption className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold tracking-tight sm:text-xl">{title}</h2>
        {intro && <div className="text-sm leading-relaxed sm:text-base">{intro}</div>}
        {legend && <div className="text-xs text-ink-2">{legend}</div>}
      </figcaption>
      {children}
      {notes && <div className="text-sm leading-relaxed text-ink-2">{notes}</div>}
      <details className="group text-sm">
        <summary className="cursor-pointer py-1 font-medium text-accent-ink">Show the numbers</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left tabular-nums">
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c} scope="col" className="border-b border-axis px-2 py-1.5 font-semibold whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i} className="border-b border-grid">
                  {row.map((cell, j) => (
                    <td key={j} className="px-2 py-1.5 whitespace-nowrap">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <SourceLine source={source} asOf={asOf} />
    </figure>
  );
}

/** A small color key: a swatch beside its words. */
export function Key({ swatch, children }: { swatch: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={`inline-block size-3 rounded-sm ${swatch}`} />
      {children}
    </span>
  );
}
