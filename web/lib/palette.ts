// The colors each split of homes uses, as CSS variables from app/globals.css. Color follows the
// thing it stands for: a borough, channel, zoning path or income band keeps its color everywhere.

export const BOROUGH_COLORS: Record<number, string> = {
  1: "var(--borough-1)",
  2: "var(--borough-2)",
  3: "var(--borough-3)",
  4: "var(--borough-4)",
  5: "var(--borough-5)",
};

const DIMENSION_COLORS: Record<string, Record<string, string>> = {
  income_band: {
    "0_30": "var(--band-1)",
    "31_50": "var(--band-2)",
    "51_80": "var(--band-3)",
    "81_120": "var(--band-4)",
    "121_165": "var(--band-5)",
  },
  channel: { city_financed: "var(--city)", required_share: "var(--required)" },
  path: { as_of_right: "var(--path-as-of-right)", rezoning: "var(--path-rezoning)" },
  borough: Object.fromEntries(Object.entries(BOROUGH_COLORS)),
};

/** The color for one category of a split; anything not known or not reported is a neutral warm gray. */
export function mixColor(dimension: string, category: string): string {
  return DIMENSION_COLORS[dimension]?.[category] ?? "var(--neutral)";
}
