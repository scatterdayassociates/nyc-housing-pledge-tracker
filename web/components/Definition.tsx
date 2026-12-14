"use client";

// A word with a dotted underline that opens its glossary entry. Uses the browser's own popover,
// so it works with a keyboard and closes with Escape or a tap outside.

import { useId, type ReactNode } from "react";
import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";

export function Definition({ term, children }: { term: GlossaryKey; children?: ReactNode }) {
  const id = useId();
  const entry = GLOSSARY[term];
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        className="cursor-help text-left [text-transform:inherit] underline decoration-dotted decoration-1 underline-offset-[3px] hover:decoration-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
      >
        {children ?? entry.term.toLowerCase()}
      </button>
      <span id={id} popover="auto" role="dialog" aria-label={entry.term} className="definition-card">
        <span className="block font-semibold">{entry.term}</span>
        <span className="mt-1 block text-sm leading-relaxed">{entry.text}</span>
        <button
          type="button"
          popoverTarget={id}
          popoverTargetAction="hide"
          className="mt-3 block text-sm text-accent-ink underline underline-offset-2"
        >
          Close
        </button>
      </span>
    </>
  );
}
