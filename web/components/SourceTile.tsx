// One figure with its label, its source and its as-of date. The source props are required, so a
// tile without a source does not compile.

import type { ReactNode } from "react";
import { BestGuessMarker } from "@/components/BestGuessMarker";
import { SourceLine, type SourceInfo } from "@/components/SourceLine";
import { isBestGuess } from "@/lib/labels";

export function SourceTile({
  label,
  value,
  children,
  source,
  asOf,
  confidence,
}: {
  label: ReactNode;
  value: ReactNode;
  children?: ReactNode;
  source: SourceInfo | SourceInfo[];
  asOf: string;
  confidence?: string | null;
}) {
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-grid bg-surface p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-ink-2">{label}</h3>
      <p className="text-2xl font-semibold tracking-tight sm:text-3xl">{value}</p>
      {children && <div className="text-sm leading-relaxed">{children}</div>}
      {isBestGuess(confidence) && <BestGuessMarker confidence={confidence!} />}
      <div className="mt-auto pt-1">
        <SourceLine source={source} asOf={asOf} />
      </div>
    </article>
  );
}
