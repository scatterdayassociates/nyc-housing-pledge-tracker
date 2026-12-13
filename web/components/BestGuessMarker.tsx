// Shown beside any number that rests partly on a counting rule below high confidence.

import Link from "next/link";
import { Definition } from "@/components/Definition";
import { confidenceLabel } from "@/lib/labels";

export function BestGuessMarker({ confidence, detail }: { confidence: string; detail?: string }) {
  return (
    <p className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded border border-dashed border-axis bg-surface px-2 py-1 text-xs text-ink-2">
      <span className="font-semibold text-ink">
        <Definition term="best_guess">Best guess</Definition>
      </span>
      <span>
        {detail ? `${detail} ` : ""}The lowest rule behind it has {confidenceLabel(confidence).toLowerCase()}.
      </span>
      <Link href="/how-we-count#rules" className="underline underline-offset-2">
        Read the rules
      </Link>
    </p>
  );
}
