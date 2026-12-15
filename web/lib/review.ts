// The link review page: what each matching rule means, how lots read, and the posted form.
import { boroughLabel } from "@/lib/labels";

/** The rules that send a link to a person, in plain words. */
export const METHOD_TEXT: Record<string, string> = {
  review_block:
    "Same tax block, different lot. The environmental review is led by the housing agency, lists a lot on the project's block, and its name closely matches the project's name or address. Lots are often merged or renumbered for a new building.",
  review_lot:
    "Same tax lot. The environmental review lists the project's lot and began within 12 years before the project started.",
  landuse_lot:
    "Same tax lot. The land use application lists the project's lot and was filed within 12 years before the project started.",
  review_number: "Named on a land use application already linked to the project.",
};

export function methodText(method: string): string {
  return METHOD_TEXT[method] ?? "A matching rule without a description yet.";
}

const DATASET_TEXT: Record<string, string> = {
  review_projects: "Environmental review",
  landuse_projects: "Land use application",
};

export function datasetText(datasetKey: string): string {
  return DATASET_TEXT[datasetKey] ?? datasetKey;
}

/** A ten-digit borough, block and lot number as "block 919, lot 7501". */
export function lotText(bbl: string): string {
  if (!/^\d{10}$/.test(bbl)) return bbl;
  return `block ${Number(bbl.slice(1, 6))}, lot ${Number(bbl.slice(6))}`;
}

/** A "919/59" pair from a source record as "block 919, lot 59". */
export function pairText(pair: string): string {
  const [block, lot] = pair.split("/");
  return lot != null ? `block ${block}, lot ${lot}` : pair;
}

/** What two records shared: a borough and block ("100919") or a full lot number. */
export function matchedOnText(method: string, matchedOn: string | null): string | null {
  if (!matchedOn) return null;
  if (/^\d{6}$/.test(matchedOn)) return `${boroughLabel(Number(matchedOn[0]))}, block ${Number(matchedOn.slice(1))}`;
  if (/^\d{10}$/.test(matchedOn)) return `${boroughLabel(Number(matchedOn[0]))}, ${lotText(matchedOn)}`;
  return method === "review_number" ? `Environmental review number ${matchedOn}` : matchedOn;
}

export const NOTE_LIMIT = 500;

/** What the page says after a save, keyed by the code the save route sends back. */
export const REVIEW_MESSAGES = {
  saved: "Saved. It applies at the next pipeline run; until then the link stays here with your decision.",
  link: "The form did not name a link. Reload the page and try again.",
  choice: "Choose accept or reject before saving.",
  note: `Keep the note under ${NOTE_LIMIT} characters.`,
  gone: "That link is no longer waiting for review, so nothing was saved.",
  connection: "The review database connection is not configured, so nothing was saved.",
} as const;

export type ReviewMessage = keyof typeof REVIEW_MESSAGES;

export type Decision = {
  projectId: string;
  datasetKey: string;
  recordKey: string;
  decision: "accept" | "reject";
  note: string | null;
};

/** Reads the posted review form. Only accept or reject, with a short note, for one link. */
export function parseDecision(form: { get(name: string): unknown }): Decision | { error: "link" | "choice" | "note" } {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const projectId = text("project_id");
  const datasetKey = text("dataset_key");
  const recordKey = text("record_key");
  const decision = text("decision");
  const note = text("note");
  if (!projectId || !datasetKey || !recordKey || [projectId, datasetKey, recordKey].some((v) => v.length > 200)) {
    return { error: "link" };
  }
  if (decision !== "accept" && decision !== "reject") return { error: "choice" };
  if (note.length > NOTE_LIMIT) return { error: "note" };
  return { projectId, datasetKey, recordKey, decision, note: note || null };
}
