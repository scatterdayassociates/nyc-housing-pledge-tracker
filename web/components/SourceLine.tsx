// Two source lines. SourceNote is the short one every number keeps on screen: who published the
// data and its as-of date. SourceLine is the full citation, with links, kept in the card's tray.

export type SourceInfo = { name: string; publisher?: string | null; url?: string | null };

/** A source the database lists, by key, or its plain name when the database doesn't have it yet. */
export function sourceInfo(
  sources: Record<string, { name: string; publisher: string | null; url: string | null }>,
  key: string,
  fallback: string,
): SourceInfo {
  const s = sources[key];
  return s ? { name: s.name, publisher: s.publisher, url: s.url } : { name: fallback };
}

/** The publisher, unless the dataset's own name already starts with it. */
export function publisherPrefix(publisher: string | null | undefined, name: string): string {
  return publisher && !name.startsWith(publisher) ? `${publisher}, ` : "";
}

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

export function SourceNote({
  source,
  asOf,
  tone = "light",
}: {
  source: SourceInfo | SourceInfo[];
  asOf: string;
  tone?: "light" | "dark";
}) {
  const list = Array.isArray(source) ? source : [source];
  const names = [...new Set(list.map((s) => s.publisher || s.name))];
  return (
    <p className={`text-xs leading-relaxed ${tone === "dark" ? "text-white/70" : "text-ink-2"}`}>
      Source: {sentence(joinAnd(names))} {sentence(asOf)}
    </p>
  );
}

export function SourceLine({
  source,
  asOf,
  label = "Source",
  tone = "light",
}: {
  source: SourceInfo | SourceInfo[];
  asOf: string;
  label?: string;
  tone?: "light" | "dark";
}) {
  const list = Array.isArray(source) ? source : [source];
  const dark = tone === "dark";
  return (
    <p className={`text-xs leading-relaxed ${dark ? "text-white/75" : "text-ink-2"}`}>
      {label}:{" "}
      {list.map((s, i) => (
        <span key={`${s.name}-${i}`}>
          {i > 0 && (i === list.length - 1 ? " and " : "; ")}
          {publisherPrefix(s.publisher, s.name)}
          {s.url ? (
            <a href={s.url} className={`underline underline-offset-2 ${dark ? "text-white" : ""}`}>
              {s.name}
            </a>
          ) : (
            s.name
          )}
        </span>
      ))}
      . {asOf}
    </p>
  );
}
