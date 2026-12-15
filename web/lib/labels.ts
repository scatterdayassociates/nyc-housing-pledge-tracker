// Plain-language words for the codes the database uses. Every code a person might see is here.

export type Channel = "city_financed" | "required_share";
export const CHANNELS: Channel[] = ["city_financed", "required_share"];

export function channelLabel(channel: string | null): string {
  if (channel === "city_financed") return "city-financed";
  if (channel === "required_share") return "required share";
  return "channel not known";
}

export function channelTitle(channel: string | null): string {
  const label = channelLabel(channel);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** The six pipeline stages, in the order homes move through them. */
export const STAGE_LABELS: Record<string, string> = {
  precertification: "Pre-certification and environmental review",
  land_use_review: "Land use review",
  predevelopment: "Pre-development and financing",
  permitting: "Permitting",
  construction: "Construction",
  lease_up: "Lease-up",
  official_clock: "Official clock",
  real_clock: "Real clock",
  real_clock_to_occupied: "Real clock to occupied",
};

/** One line under each stage name on the Pipeline screen. */
export const STAGE_NOTES: Record<string, string> = {
  precertification: "Rezoning projects getting ready for formal review",
  land_use_review: "The formal public review of a rezoning",
  predevelopment: "Lining up the money and the design before the loan closes",
  permitting: "Runs alongside other stages",
  construction: "From the loan closing to the first certificate of occupancy",
  lease_up: "Renting the homes through the housing lottery",
};

export function stageLabel(stage: string): string {
  return STAGE_LABELS[stage] ?? stage.replaceAll("_", " ");
}

export const MILESTONE_LABELS: Record<string, string> = {
  first_public_trace: "First public record",
  review_filed: "Environmental review filed",
  landuse_filed: "Land use application filed",
  landuse_certified: "Land use application certified for formal review",
  landuse_approved: "Land use approved",
  nb_filed: "New building job filed",
  first_permit: "First building permit",
  started: "Started: loan closed or marketing began",
  lottery_opened: "Housing lottery opened",
  finished: "Finished: first certificate of occupancy",
  final_certificate: "Final certificate of occupancy",
  occupied: "Occupied: lottery filled",
};

export function milestoneLabel(item: string): string {
  return MILESTONE_LABELS[item] ?? item.replaceAll("_", " ");
}

export function pathLabel(path: string | null): string {
  if (path === "rezoning") return "Rezoning";
  if (path === "as_of_right") return "As-of-right (allowed under existing zoning)";
  return "Not known";
}

export function gradeLabel(grade: string | null): string {
  return grade ? `Grade ${grade}` : "Not graded";
}

export const BOROUGHS: Record<number, string> = {
  1: "Manhattan",
  2: "Bronx",
  3: "Brooklyn",
  4: "Queens",
  5: "Staten Island",
};

export function boroughLabel(borough: number | null): string {
  return borough != null && BOROUGHS[borough] ? BOROUGHS[borough] : "Borough not known";
}

/** 406 -> "Queens Community District 6". */
export function districtLabel(district: number | null, borough: number | null): string {
  if (district == null) return boroughLabel(borough);
  const b = Math.floor(district / 100);
  return `${boroughLabel(b)} Community District ${district % 100}`;
}

export type Confidence = "high" | "medium_high" | "medium" | "low";

export function confidenceLabel(confidence: string | null): string {
  switch (confidence) {
    case "high":
      return "High confidence";
    case "medium_high":
      return "Medium-high confidence";
    case "medium":
      return "Medium confidence";
    case "low":
      return "Low confidence";
    default:
      return "Confidence not stated";
  }
}

export function isBestGuess(confidence: string | null | undefined): boolean {
  return confidence != null && confidence !== "high";
}

export function countsLabel(counts: string): string {
  if (counts === "yes") return "Counts";
  if (counts === "no") return "Does not count";
  return "The city counts these, but they add no new home";
}

export function targetKindLabel(kind: string): string {
  if (kind === "published") return "Published target";
  if (kind === "interpolated") return "Estimated between published targets";
  return "What is left to reach 200,000, spread evenly";
}

// ---------------------------------------------------------------- income bands, steps and splits

/** Income bands as the housing agency reports them, lowest first, in shares of Area Median Income. */
export const INCOME_BANDS: Record<string, { name: string; detail: string }> = {
  "0_30": { name: "Extremely low income", detail: "up to 30 percent of Area Median Income" },
  "31_50": { name: "Very low income", detail: "31 to 50 percent of Area Median Income" },
  "51_80": { name: "Low income", detail: "51 to 80 percent of Area Median Income" },
  "81_120": { name: "Moderate income", detail: "81 to 120 percent of Area Median Income" },
  "121_165": { name: "Middle income", detail: "121 to 165 percent of Area Median Income" },
  not_reported: { name: "Not placed in a band", detail: "homes the agency lists outside these income bands" },
};

/** The steps the quarterly charts follow, in order. */
export const ACTIVITY_STEPS: Record<string, { name: string; homesLabel: string }> = {
  started: { name: "Started", homesLabel: "homes started" },
  first_permit: { name: "Permit issued", homesLabel: "homes in buildings with a first building permit" },
  finished: { name: "Finished", homesLabel: "homes finished" },
  lottery_opened: { name: "Lottery opened", homesLabel: "homes opened for lottery applications" },
  landuse_approved: { name: "Land use approved", homesLabel: "homes approved in land use review" },
  first_public_trace: { name: "New projects seen", homesLabel: "homes in projects seen for the first time" },
};

/** The name and an optional short explanation for one category of a split of homes started. */
export function mixCategoryLabel(dimension: string, category: string): { name: string; detail?: string } {
  if (dimension === "income_band") return INCOME_BANDS[category] ?? { name: "Not known" };
  if (dimension === "channel") return category === "unknown" ? { name: "Not known" } : { name: channelTitle(category) };
  if (dimension === "path") {
    if (category === "as_of_right") return { name: "As-of-right", detail: "allowed under existing zoning" };
    if (category === "rezoning") return { name: "Rezoning", detail: "needed a change to the zoning" };
    return { name: "Not known" };
  }
  if (dimension === "borough") return { name: boroughLabel(category === "unknown" ? null : Number(category)) };
  return { name: category };
}
