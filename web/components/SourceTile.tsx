// One figure with its label, a short source line and its as-of date on screen, and the rest in a
// tray. The source props are required, so a tile without a source does not compile.

import type { ReactNode } from "react";
import { BestGuessMarker } from "@/components/BestGuessMarker";
import { Card, type Accent } from "@/components/Card";
import { SourceLine, SourceNote, type SourceInfo } from "@/components/SourceLine";
import { Tray } from "@/components/Tray";
import { isBestGuess } from "@/lib/labels";

export function SourceTile({
  label,
  value,
  pending = false,
  meta,
  children,
  source,
  asOf,
  asOfShort,
  confidence,
  accent = "brand",
}: {
  label: ReactNode;
  value: ReactNode;
  /** True while the figure waits for data: the value is then a status, not a number. */
  pending?: boolean;
  /** One short line under the value, such as the goal. */
  meta?: ReactNode;
  /** Explanations, shown only when the tray is opened. */
  children?: ReactNode;
  source: SourceInfo | SourceInfo[];
  /** The full as-of text, in the tray. */
  asOf: string;
  /** The short as-of text, always on screen. */
  asOfShort: string;
  confidence?: string | null;
  accent?: Accent;
}) {
  return (
    <Card as="article" accent={accent} className="flex flex-col gap-2 p-4 sm:p-5">
      <h3 className="text-xs font-semibold tracking-wider text-ink-2 uppercase">{label}</h3>
      <p
        className={
          pending ? "text-xl font-semibold tracking-tight text-ink-2" : "text-3xl font-bold tracking-tight tabular-nums sm:text-4xl"
        }
      >
        {value}
      </p>
      {meta && <p className="text-sm font-medium">{meta}</p>}
      {isBestGuess(confidence) && <BestGuessMarker confidence={confidence!} />}
      <div className="mt-auto flex flex-col gap-2 pt-1">
        <SourceNote source={source} asOf={asOfShort} />
        <Tray>
          {children && <div className="flex flex-col gap-2">{children}</div>}
          <SourceLine source={source} asOf={asOf} />
        </Tray>
      </div>
    </Card>
  );
}
