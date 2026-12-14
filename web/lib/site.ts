// The site's name, and the plan it follows as the Mayor's Office announced it.

export const SITE_NAME = "New York City Affordable Housing Production Tracker";

/** A browser-tab title for one screen. */
export function pageTitle(screen: string): string {
  return `${screen}: ${SITE_NAME}`;
}

/**
 * Block by Block, as announced. The release is listed in seeds/datasets.yaml
 * (block_by_block_announcement); the capital figure is also in seeds/targets.yaml
 * (housing_capital_dollars_five_years). The page prefers the database's copy of the release's
 * name and link, and falls back to these.
 */
export const PLAN = {
  name: "Block by Block: The Housing Plan for a New Era",
  shortName: "Block by Block",
  mayor: "Zohran Mamdani",
  announcedOn: "2026-05-26",
  years: 10,
  capital: "22 billion dollars",
  capitalYears: "five-year",
  announcementUrl: "https://www.nyc.gov/mayors-office/news/2026/05/mayor-mamdani-releases--block-by-block--the-housing-plan-for-a-n",
} as const;

/**
 * When the source schedules on the Methodology and Sources page were last checked: each
 * dataset's update frequency on its New York City Open Data page, and the Mayor's Management
 * Report's stated schedule (seeds/datasets.yaml, mayors_management_report).
 */
export const SCHEDULE_CHECKED_ON = "2026-12-13";
