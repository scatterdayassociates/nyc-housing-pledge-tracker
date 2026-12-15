import { describe, expect, it } from "vitest";
import { lotText, matchedOnText, methodText, pairText, parseDecision } from "@/lib/review";

const form = (fields: Record<string, string>) => new URLSearchParams(fields);
const link = { project_id: "hpd-50467", dataset_key: "review_projects", record_key: "row-5m5c~uamy_snzp" };

describe("review form", () => {
  it("accepts accept or reject with an optional note", () => {
    expect(parseDecision(form({ ...link, decision: "accept", note: "  Same building.  " }))).toEqual({
      projectId: "hpd-50467",
      datasetKey: "review_projects",
      recordKey: "row-5m5c~uamy_snzp",
      decision: "accept",
      note: "Same building.",
    });
    expect(parseDecision(form({ ...link, decision: "reject" }))).toMatchObject({ decision: "reject", note: null });
  });
  it("refuses anything else", () => {
    expect(parseDecision(form({ ...link, decision: "queued" }))).toEqual({ error: "choice" });
    expect(parseDecision(form({ ...link }))).toEqual({ error: "choice" });
    expect(parseDecision(form({ ...link, project_id: "", decision: "accept" }))).toEqual({ error: "link" });
    expect(parseDecision(form({ ...link, decision: "accept", note: "x".repeat(501) }))).toEqual({ error: "note" });
    expect(parseDecision(form({ ...link, decision: "accept", note: "x".repeat(500) }))).toMatchObject({ decision: "accept" });
  });
});

describe("review wording", () => {
  it("reads lots and blocks in words", () => {
    expect(lotText("1009197501")).toBe("block 919, lot 7501");
    expect(pairText("919/59")).toBe("block 919, lot 59");
    expect(matchedOnText("review_block", "100919")).toBe("Manhattan, block 919");
    expect(matchedOnText("review_lot", "3014630016")).toBe("Brooklyn, block 1463, lot 16");
    expect(matchedOnText("review_number", "13HPD037M")).toBe("Environmental review number 13HPD037M");
  });
  it("describes every rule that can queue a link", () => {
    for (const method of ["review_block", "review_lot", "landuse_lot"]) expect(methodText(method)).not.toMatch(/without a description/);
  });
});
