import { describe, expect, it } from "vitest";
import { displayName, stripProgramCodes } from "@/lib/names";

describe("project names and addresses", () => {
  it.each([
    ["40 WEST 167 STREET _HPS", "40 West 167 Street"],
    ["834 RIVERSIDE DRIVE HDFC.GPP.FY23", "834 Riverside Drive HDFC"],
    ["HP 319-321 WEST 38TH STREET HDFC.HPO.FY22", "HP 319-321 West 38th Street HDFC"],
    ["APEX PLACE", "Apex Place"],
    ["108-60 HORACE HARDING EXPWY", "108-60 Horace Harding Expressway"],
    ["108-75 62 DRIVE", "108-75 62 Drive"],
    ["2838 WEBB AVE", "2838 Webb Avenue"],
    ["E 39 ST", "East 39 Street"],
    ["ST. ANN'S TERRACE", "St. Ann's Terrace"],
    ["THE BRIDGE. 3500 PARK AVE", "The Bridge. 3500 Park Avenue"],
    ["NYCHA FULTON HOUSES", "NYCHA Fulton Houses"],
    ["CORE NYC", "CORE NYC"],
    ["1234 AVENUE S", "1234 Avenue S"],
    ["BROOK 156", "Brook 156"],
    ["HOUSE OF THE GOOD SHEPHERD", "House of the Good Shepherd"],
    ["VBK ALAFIA PHASE III", "VBK Alafia Phase III"],
    ["TCB. 103-107 WEST TREMONT AVENUE", "TCB. 103-107 West Tremont Avenue"],
    ["NRP-FOXY-SELFHELP. SOL ON PARK", "NRP-Foxy-Selfhelp. Sol on Park"],
    ["MT. HOPE COURT", "Mt. Hope Court"],
  ])("%s -> %s", (raw, shown) => {
    expect(displayName(raw)).toBe(shown);
  });

  it("leaves names already in mixed case alone, apart from street words", () => {
    expect(displayName("Lambert Parcel 3 Non-ULURP Modifications")).toBe("Lambert Parcel 3 Non-ULURP Modifications");
    expect(displayName("WIN Powers")).toBe("WIN Powers");
    expect(displayName("438 Concord Avenue Rezoning")).toBe("438 Concord Avenue Rezoning");
  });

  it("drops only codes attached to the end", () => {
    expect(stripProgramCodes("SITE 2.5")).toBe("SITE 2.5");
    expect(stripProgramCodes("ACME INC.")).toBe("ACME INC.");
    expect(stripProgramCodes("A_B STREET")).toBe("A_B STREET");
  });

  it("says when a name is missing", () => {
    expect(displayName(null)).toBe("Name not listed");
  });
});
