// Every chart sits in one of these: a title, a one-line takeaway, the chart and a short source
// line on screen; notes, the numbers behind the chart and the full citation in a tray. Nothing on
// the page depends on the chart alone.

import type { ReactNode } from "react";
import { Card, CardFooter, type Accent } from "@/components/Card";
import { SourceLine, SourceNote, type SourceInfo } from "@/components/SourceLine";
import { Tray } from "@/components/Tray";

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
  asOfShort,
  accent = "brand",
}: {
  title: string;
  intro?: ReactNode;
  legend?: ReactNode;
  children: ReactNode;
  notes?: ReactNode;
  table: FigureTable;
  source: SourceInfo | SourceInfo[];
  asOf: string;
  asOfShort: string;
  accent?: Accent;
}) {
  return (
    <Card as="figure" accent={accent} className="flex min-w-0 flex-col gap-3 p-4 sm:p-6">
      <figcaption className="flex flex-col gap-2">
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
        {intro && <div className="text-sm leading-relaxed text-ink sm:text-base">{intro}</div>}
        {legend && <div className="text-xs text-ink-2">{legend}</div>}
      </figcaption>
      {children}
      <CardFooter inset="4">
        <SourceNote source={source} asOf={asOfShort} />
        <Tray label="Notes and numbers">
          {notes && <div className="text-ink-2">{notes}</div>}
          <div className="overflow-x-auto">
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
          <SourceLine source={source} asOf={asOf} />
        </Tray>
      </CardFooter>
    </Card>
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
