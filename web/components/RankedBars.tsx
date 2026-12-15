// Ranked horizontal bars in plain HTML: a name, a bar on a shared scale and the figures, one row
// per part, largest first. Names and figures are printed, so color only repeats what the row says.

import { homes } from "@/lib/format";
import { shareText, wholeShares } from "@/lib/trends";

export type RankedBar = { key: string; name: string; homes: number; color: string; detail?: string };

export function RankedBars({ bars, label }: { bars: RankedBar[]; label: string }) {
  const max = Math.max(...bars.map((b) => b.homes), 1);
  const shares = wholeShares(bars.map((b) => b.homes));
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {bars.map((bar, i) => (
        <li key={bar.key} className="grid grid-cols-[7.5rem_1fr_6.5rem] items-center gap-3 text-sm">
          <span className="leading-snug font-medium">
            {bar.name}
            {bar.detail && <span className="block text-xs font-normal text-ink-2">{bar.detail}</span>}
          </span>
          <span className="h-4 rounded-r-sm bg-page" aria-hidden="true">
            <span className="block h-4 rounded-r-sm" style={{ width: `${(bar.homes / max) * 100}%`, minWidth: bar.homes > 0 ? 2 : 0, background: bar.color }} />
          </span>
          <span className="text-right leading-snug tabular-nums">
            <span className="font-mono font-bold">{homes(bar.homes)}</span>
            <span className="block text-xs whitespace-nowrap text-ink-2">{shareText(shares[i], bar.homes)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
