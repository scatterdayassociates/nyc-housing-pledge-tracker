// Display forms of project names and addresses from the source data.
//
// Names are proper names, so their words stay. Three things change for reading:
// program codes the housing agency appends ("_HPS", ".GPP.FY23") are dropped, names written
// in all capitals are shown in title case, and common street abbreviations are spelled out.
// The name exactly as listed is still shown on the project page.

/** Street words abbreviated in the source, spelled out. One list, tested. */
const STREET_WORDS: Record<string, string> = {
  AVE: "Avenue",
  AV: "Avenue",
  BLVD: "Boulevard",
  PKWY: "Parkway",
  PKY: "Parkway",
  EXPWY: "Expressway",
  EXPY: "Expressway",
  HWY: "Highway",
  TPKE: "Turnpike",
  CONC: "Concourse",
  PL: "Place",
  RD: "Road",
  CT: "Court",
  TER: "Terrace",
  LN: "Lane",
  SQ: "Square",
  DR: "Drive",
  ST: "Street",
};

/** Single-letter directions, spelled out only before a street number or name. */
const DIRECTIONS: Record<string, string> = { E: "East", W: "West", N: "North", S: "South" };

/** Words kept in capitals: they are part of an organization's or program's own name. */
const KEEP_UPPER = new Set([
  "HDFC", // language-lint-ignore: a word from source names, kept as listed
  "NYCHA", // language-lint-ignore: a word from source names, kept as listed
  "NYC", // language-lint-ignore: a word from source names, kept as listed
  "NY",
  "LLC",
  "LP",
  "II",
  "III",
  "IV",
  "VI",
  "VII",
  "VIII",
  "IX",
  "XI",
  "XII",
  "CORE",
  "WIN",
  "HP",
]);

/** Short words with no vowels that are not initials. */
const NOT_INITIALS = new Set(["ST", "MT", "DR", "JR", "SR", "MR", "MS", "MRS", "PL", "CT", "LN", "RD"]);

const SMALL_WORDS = new Set(["OF", "AND", "THE", "AT", "ON", "IN", "FOR", "TO", "A"]);

/** Drop program codes attached to the end of a name: "STREET _HPS", "HDFC.GPP.FY23". */
export function stripProgramCodes(raw: string): string {
  return raw
    .replace(/\s*_[A-Z0-9]+$/, "")
    .replace(/(?<=\S)(?:\.(?=[A-Z0-9]*[A-Z])[A-Z0-9]+)+$/, "")
    .trim();
}

function titleWord(word: string, index: number): string {
  // Keep any punctuation around the word, change only the letters.
  const match = /^([^A-Za-z0-9]*)([A-Za-z0-9'.-]*?)([^A-Za-z0-9]*)$/.exec(word);
  if (!match) return word;
  const [, lead, core, trail] = match;
  if (!core) return word;
  // Each part of a hyphenated word follows the same rules: "NRP-FOXY" -> "NRP-Foxy".
  if (core.includes("-") && !/^\d/.test(core)) {
    return lead + core.split("-").map((part, j) => titleWord(part, index + j)).join("-") + trail;
  }
  const upper = core.toUpperCase();
  if (KEEP_UPPER.has(upper)) return lead + upper + trail;
  // Initials with no vowels ("VBK", "TCB", "NRP") stay in capitals; street words do not.
  if (/^[B-DF-HJ-NP-TV-XZ]{2,5}$/.test(upper) && !NOT_INITIALS.has(upper)) return lead + upper + trail;
  if (index > 0 && SMALL_WORDS.has(upper)) return lead + core.toLowerCase() + trail;
  // Ordinals and numbers: "38TH" -> "38th", "319-321" unchanged.
  if (/^\d/.test(core)) return lead + core.toLowerCase() + trail;
  const titled = core
    .toLowerCase()
    .replace(/(^|[-.'])([a-z])/g, (_, sep: string, ch: string) =>
      sep === "'" ? sep + ch : sep + ch.toUpperCase(),
    );
  return lead + titled + trail;
}

function expandStreetWords(words: string[]): string[] {
  return words.map((word, i) => {
    const bare = word.toUpperCase().replace(/\.$/, "");
    const next = words[i + 1];
    if (DIRECTIONS[bare] && next && /^[0-9A-Za-z]/.test(next) && i < words.length - 1) {
      // "E 39 ST" -> "East 39 Street"; a lone letter elsewhere is left alone.
      if (/^\d/.test(next) || i === 0 || /^\d/.test(words[i - 1] ?? "")) return DIRECTIONS[bare];
    }
    if (STREET_WORDS[bare]) {
      // "ST" only at the end or after a number, so "ST. ANN'S" (Saint Ann's) is not touched.
      if (bare === "ST" && i < words.length - 1 && !/^\d/.test(words[i - 1] ?? "")) return word;
      if (bare === "DR" && i < words.length - 1) return word;
      return STREET_WORDS[bare];
    }
    return word;
  });
}

/** A name or address as shown on screen. */
export function displayName(raw: string | null): string {
  if (!raw) return "Name not listed";
  const stripped = stripProgramCodes(raw.trim().replace(/\s+/g, " "));
  const words = expandStreetWords(stripped.split(" "));
  const allCaps = !/[a-z]/.test(stripped);
  if (!allCaps) return words.join(" ");
  return words.map((w, i) => (/[a-z]/.test(w) ? w : titleWord(w, i))).join(" ");
}
