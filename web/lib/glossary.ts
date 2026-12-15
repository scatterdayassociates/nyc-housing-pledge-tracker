// The one glossary. Every dotted-underline word on the site opens one of these entries, and the
// Methodology and Sources page lists them all.

export type GlossaryEntry = { term: string; text: string };

export const GLOSSARY = {
  started: {
    term: "Started",
    text: "A home counts as started on the day its project's loan closes and its regulatory agreement is signed. Homes with no city loan count when the building's owner files its notice that it will begin marketing the affordable homes. This is the date the housing agency reports.",
  },
  finished: {
    term: "Finished",
    text: "The first certificate of occupancy for the building, temporary or final, or the housing agency's own completion date, whichever comes first. It means people may legally move in.",
  },
  occupied: {
    term: "Occupied",
    text: "The day a building's housing lottery reports every affordable home filled. That date is often not published, so many occupied dates are estimates and are labeled that way.",
  },
  official_clock: {
    term: "Official clock",
    text: "Time from start to finish: from the loan closing to the first certificate of occupancy. This is the span the city usually reports.",
  },
  real_clock: {
    term: "Real clock",
    text: "Time from a project's first public record, such as its earliest environmental review or building filing, to the day it finishes. It includes the years of planning, review and financing before the start.",
  },
  channel: {
    term: "Channel",
    text: "How a home comes to be affordable. City-financed homes have a city loan. Required-share homes are required by a tax break or a zoning rule, with no city loan.",
  },
  city_financed: {
    term: "City-financed",
    text: "Homes in projects that closed a city loan. The city sets their rents and incomes in a regulatory agreement in exchange for the money.",
  },
  required_share: {
    term: "Required share",
    text: "Affordable homes a private building must include because of a tax break or a zoning rule, with no city loan. Think of it as the affordable share a builder agrees to in exchange for building more or paying less tax.",
  },
  fiscal_year: {
    term: "Fiscal year",
    text: "The city's budget year runs from July 1 to June 30 and is named for the year it ends. July 1, 2026 to June 30, 2027 is Fiscal Year 2027.",
  },
  area_median_income: {
    term: "Area Median Income",
    text: "The middle household income for the New York City region, set each year by the federal housing department. Rents and income limits for affordable homes are set as a share of it.",
  },
  deeply_affordable: {
    term: "Deeply affordable",
    text: "Homes for households earning 60 percent of Area Median Income or less. The open data groups homes in bands of 0 to 30, 31 to 50 and 51 to 80 percent, so the count is a range: the low end is the first two bands and the high end adds the third.",
  },
  formerly_homeless: {
    term: "Formerly homeless households",
    text: "Homes set aside for households leaving shelter or the street. These are not in the project-level open data, so the figure comes from the Mayor's Management Report, which is published twice a year.",
  },
  preserved: {
    term: "Preserved homes",
    text: "Existing homes kept affordable through repairs, new agreements or new owners. They count toward a separate goal of 200,000 preserved homes, not toward the 200,000 new homes.",
  },
  down_payment_assistance: {
    term: "Down payment assistance",
    text: "Help with the down payment for first-time buyers. The city includes these purchases in its new construction figures, but no new home is built, so this tracker shows them separately.",
  },
  counting_rule: {
    term: "Counting rule",
    text: "A written rule for whether a program's homes count toward the pledge, and from which date. Each number on this site carries the rule that produced it.",
  },
  best_guess: {
    term: "Best guess",
    text: "Part of this number comes from a program whose counting rule is below high confidence: the city has not said plainly whether, or when, those homes count. Read the rule on the Methodology and Sources page.",
  },
  quality_grade: {
    term: "Data quality grade",
    text: "How well a building's records line up. Grade A has a start date, a new building job and a certificate of occupancy in a sensible order. Grade B is missing one of those or was matched by tax lot only. Grade C has dates out of order or two or more missing; it is counted in totals but left out of typical stage times.",
  },
  rezoning: {
    term: "Rezoning",
    text: "A project that needed the zoning changed, through the city's formal public land use review, before it could be built.",
  },
  as_of_right: {
    term: "As-of-right",
    text: "A project allowed under the zoning already in place, so it needs building permits but no land use vote.",
  },
  fast_track: {
    term: "Fast Track district",
    text: "One of 12 community districts where, from January 1, 2027, eligible rezoning proposals that create affordable housing get a 90-day public review, under the Mayor's Office announcement of October 1, 2026.",
  },
  district_target: {
    term: "2030 target",
    text: "The Fair Housing Growth Strategy's five-year goal for a community district: new homes finished from January 1, 2026 to December 31, 2030, minus homes lost. A quarter of each district's target is to be affordable. The report, published in October 2026, calls the targets a shared destination rather than mandates.",
  },
  candidate: {
    term: "Candidate project",
    text: "A project in the public record, such as a rezoning or an environmental review, that has not started yet. Candidates are in the pipeline and the forecast but are not counted as started.",
  },
  estimated: {
    term: "Estimated",
    text: "A value this tracker filled in because the source does not give it, such as the homes in a project that has not stated them, or the day a lottery filled. Estimated values are always labeled.",
  },
  forecast_range: {
    term: "Forecast range",
    text: "The forecast runs the coming years 2,000 times, each with a different plausible mix of which projects start and when. The band holds the middle 8 in 10 of those outcomes; the middle estimate is the outcome in the center.",
  },
  back_test: {
    term: "Back-test",
    text: "A check of the forecast method: run it as if it were an earlier date, using only what was known then, and see whether its range held what actually happened next.",
  },
  expected_to_date: {
    term: "Expected by now",
    text: "The homes the yearly targets add up to by the last day the data covers, counting part of the current year in proportion to the days that have passed.",
  },
  precertification: {
    term: "Pre-certification and environmental review",
    text: "The months a rezoning spends getting ready for formal public review: environmental studies and the city planning agency's review of the application.",
  },
  land_use_review: {
    term: "Land use review",
    text: "The formal public review of a rezoning, from certification through votes by the community board, borough president, City Planning Commission and City Council.",
  },
  predevelopment: {
    term: "Pre-development and financing",
    text: "Lining up the land, design, permits and money before the loan closes and the project starts.",
  },
  permitting: {
    term: "Permitting",
    text: "From the new building job filing to the first building permit. It runs alongside pre-development and sometimes construction, so its homes are also counted in those stages.",
  },
  construction: {
    term: "Construction",
    text: "From the start (the loan closing) to the first certificate of occupancy.",
  },
  lease_up: {
    term: "Lease-up",
    text: "From the first certificate of occupancy until the housing lottery has filled every affordable home.",
  },
  flagged_stage: {
    term: "Flagged stage",
    text: "A stage where two or more of its measures are past their thresholds over the last 12 months of data. One odd number never flags a stage by itself, and a measure with too little data behind it is never past its threshold.",
  },
  flow_ratio: {
    term: "Flow",
    text: "Homes leaving a stage for every 100 that entered it in the 12 months. Like a bathtub: below 100, it fills faster than it drains.",
  },
  queue_trend: {
    term: "Queue trend",
    text: "Homes waiting in a stage on the last day of the data, against six months earlier.",
  },
  stalled_share: {
    term: "Stalled projects",
    text: "The share of projects waiting in a stage that have waited longer than 8 in 10 past projects took to move on, with no new public record since they entered.",
  },
  real_clock_share: {
    term: "Share of the real clock",
    text: "A stage's median time against the median time from a project's first public record to finished. Stages overlap, so the shares don't add up to one. Shown for context only.",
  },
  published_benchmark: {
    term: "Published benchmark",
    text: "A stage time the city or a researcher has published, such as the city's May 2026 report on speeding up housing. This tracker compares its own medians with them and says why they differ.",
  },
  reform: {
    term: "Reform",
    text: "A change the city has announced to make a stage faster, with a target time. This tracker judges a reform only after it has started and at least 10 projects that entered the stage since then have left it.",
  },
} satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;
