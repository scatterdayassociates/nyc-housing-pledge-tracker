// A doughnut drawn on the server as plain SVG: one slice per part, a two-pixel gap between
// slices, the total in the middle, and a legend that prints each part's name, homes and share,
// so nothing depends on telling the colors apart. Each slice also has a hover title.

import { homes, homesWord } from "@/lib/format";
import { doughnutArcs, shareText, wholeShares } from "@/lib/trends";

export type DoughnutPart = { key: string; name: string; detail?: string; homes: number; color: string };

const SIZE = 168;
const OUTER = 82;
const INNER = 56;

export function Doughnut({ parts, label, centerWord = "homes" }: { parts: DoughnutPart[]; label: string; centerWord?: string }) {
  const total = parts.reduce((sum, p) => sum + p.homes, 0);
  if (total <= 0) return <p className="text-sm text-ink-2">No homes in this period.</p>;
  const shares = wholeShares(parts.map((p) => p.homes));
  const arcs = doughnutArcs(
    parts.map((p) => p.homes),
    OUTER,
    INNER,
    2,
  );
  const summary = parts.map((p, i) => `${p.name}: ${homesWord(p.homes)}, ${shareText(shares[i], p.homes)}`).join("; ");
  return (
    <div className="@container">
      <div className="flex flex-col items-center gap-4 @md:flex-row @md:items-center">
        <svg
          viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`}
          className="size-40 shrink-0"
          role="img"
          aria-label={`${label}. ${homesWord(total)} in all. ${summary}.`}
        >
          {arcs.map((arc) => {
            const part = parts[arc.index];
            return (
              <path key={part.key} d={arc.path} fill={part.color} fillRule={arc.fullRing ? "evenodd" : undefined}>
                <title>{`${part.name}: ${homesWord(part.homes)}, ${shareText(shares[arc.index], part.homes)}`}</title>
              </path>
            );
          })}
          <text textAnchor="middle" y={2} className="fill-ink font-mono text-[22px] font-bold">
            {homes(total)}
          </text>
          <text textAnchor="middle" y={22} className="fill-ink-2 text-[12px]">
            {centerWord}
          </text>
        </svg>
        <ul className="flex w-full flex-col gap-2 text-sm">
          {parts.map((part, i) => (
            <li key={part.key} className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-1 inline-block size-3 shrink-0 rounded-sm" style={{ background: part.color }} />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="font-medium">{part.name}</span>
                {part.detail && <span className="block text-xs text-ink-2">{part.detail}</span>}
              </span>
              <span className="text-right leading-snug tabular-nums">
                <span className="font-mono font-bold">{homes(part.homes)}</span>
                <span className="block text-xs whitespace-nowrap text-ink-2">{shareText(shares[i], part.homes)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
