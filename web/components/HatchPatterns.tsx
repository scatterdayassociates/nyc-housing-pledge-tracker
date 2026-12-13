// Hatch fills for charts: estimated and best-guess marks use a lighter wash of the channel's
// color with 45-degree lines, so they read differently without relying on color alone.

const PATTERNS = [
  { id: "hatch-city", line: "#257de0", wash: "#d9e8fb" },
  { id: "hatch-required", line: "#f47230", wash: "#fde3d6" },
  { id: "hatch-before", line: "#8f8f8f", wash: "#e4e4e4" },
];

export function HatchPatterns() {
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute" }}>
      <defs>
        {PATTERNS.map((p) => (
          <pattern key={p.id} id={p.id} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={p.wash} />
            <line x1="1" y1="0" x2="1" y2="6" stroke={p.line} strokeWidth="2" />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}
