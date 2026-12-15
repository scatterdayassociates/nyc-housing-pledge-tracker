// A white card with a colored left edge. The edge names what the card is about: near-black
// ("brand") for the site's own figures, a channel's hue for one channel, and the goal tiles' own
// hues. A card that cites its source ends in a cream footer, as the article's charts do.

import type { CSSProperties, ReactNode } from "react";

export type Accent = "brand" | "city" | "required" | "deep" | "brown" | "plum" | "neutral" | "flag";

const EDGE: Record<Accent, string> = {
  brand: "var(--brand)",
  city: "var(--city)",
  required: "var(--required)",
  deep: "var(--deep)",
  brown: "var(--brown)",
  plum: "var(--plum)",
  neutral: "var(--neutral)",
  flag: "var(--flag)",
};

export const CARD = "rounded-lg border border-l-4 border-grid bg-surface shadow-[0_1px_2px_rgb(26_19_8/0.05)]";

export function edgeStyle(accent: Accent): CSSProperties {
  return { borderLeftColor: EDGE[accent] };
}

export function Card({
  as: Tag = "section",
  accent = "brand",
  className = "",
  children,
  id,
  ...aria
}: {
  as?: "section" | "article" | "li" | "figure" | "div";
  accent?: Accent;
  className?: string;
  children: ReactNode;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Tag id={id} className={`${CARD} ${className}`} style={edgeStyle(accent)} {...aria}>
      {children}
    </Tag>
  );
}

// The footer runs to the card's edges, so its negative margins match the card's own padding.
const FOOTER_EDGES = {
  "4": "-mx-4 -mb-4 px-4 sm:-mx-6 sm:-mb-6 sm:px-6",
  "5": "-mx-5 -mb-5 px-5 sm:-mx-6 sm:-mb-6 sm:px-6",
  tile: "-mx-4 -mb-4 px-4 sm:-mx-5 sm:-mb-5 sm:px-5",
} as const;

/**
 * The cream band at the foot of a card, for its source line and tray. `inset` names the card's
 * padding: "4" for p-4 sm:p-6, "5" for p-5 sm:p-6 and "tile" for p-4 sm:p-5.
 */
export function CardFooter({ inset, children }: { inset: keyof typeof FOOTER_EDGES; children: ReactNode }) {
  return (
    <div className={`mt-auto flex flex-col gap-2 rounded-br-[7px] border-t border-grid bg-footer pt-3 pb-1 ${FOOTER_EDGES[inset]}`}>
      {children}
    </div>
  );
}

/** A small rounded label, for a status or a rule's confidence. */
export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "brand" | "dark" | "flag" }) {
  const style =
    tone === "brand"
      ? "bg-brand-wash text-brand"
      : tone === "dark"
        ? "bg-white/15 text-white"
        : tone === "flag"
          ? "bg-flag-wash text-flag ring-1 ring-flag/30"
          : "bg-page text-ink-2 ring-1 ring-grid";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>{children}</span>;
}
