// "Source: publisher, name. As-of text." Every number on the site sits above one of these.

export type SourceInfo = { name: string; publisher?: string | null; url?: string | null };

/** The publisher, unless the dataset's own name already starts with it. */
export function publisherPrefix(publisher: string | null | undefined, name: string): string {
  return publisher && !name.startsWith(publisher) ? `${publisher}, ` : "";
}

export function SourceLine({
  source,
  asOf,
  label = "Source",
}: {
  source: SourceInfo | SourceInfo[];
  asOf: string;
  label?: string;
}) {
  const list = Array.isArray(source) ? source : [source];
  return (
    <p className="text-xs leading-relaxed text-ink-2">
      {label}:{" "}
      {list.map((s, i) => (
        <span key={`${s.name}-${i}`}>
          {i > 0 && (i === list.length - 1 ? " and " : "; ")}
          {publisherPrefix(s.publisher, s.name)}
          {s.url ? (
            <a href={s.url} className="underline underline-offset-2">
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
