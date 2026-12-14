// A white card with a colored left edge. The edge names what the card is about: navy ("brand")
// for the site's own figures, a channel's hue for one channel, and the goal tiles' own hues.

import type { CSSProperties, ReactNode } from "react";

export type Accent = "brand" | "city" | "required" | "violet" | "aqua" | "magenta" | "slate";

const EDGE: Record<Accent, string> = {
  brand: "var(--brand)",
  city: "var(--city)",
  required: "var(--required)",
  violet: "var(--violet)",
  aqua: "var(--aqua)",
  magenta: "var(--magenta)",
  slate: "var(--slate)",
};

export const CARD = "rounded-lg border border-l-4 border-grid bg-surface shadow-[0_1px_3px_rgb(15_23_42/0.07)]";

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

/** A small rounded label, for a status or a rule's confidence. */
export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "brand" | "dark" }) {
  const style =
    tone === "brand"
      ? "bg-brand-wash text-brand"
      : tone === "dark"
        ? "bg-white/15 text-white"
        : "bg-page text-ink-2 ring-1 ring-grid";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>{children}</span>;
}
