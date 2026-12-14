import type { ReactNode } from "react";
import { date } from "@/lib/format";

/**
 * When a missing figure is expected, put first in a card's tray. `by` marks a deadline
 * ("Expected by January 30, 2027") rather than a projected date.
 */
export function Expected({
  on,
  by = false,
  tone = "light",
  children,
}: {
  on: string | null | undefined;
  by?: boolean;
  tone?: "light" | "dark";
  children?: ReactNode;
}) {
  return (
    <p>
      <span className={`font-semibold ${tone === "dark" ? "text-white" : "text-ink"}`}>
        {on ? `Expected ${by ? "by " : ""}${date(on)}.` : "Expected with the next release."}
      </span>
      {children ? <> {children}</> : null}
    </p>
  );
}
