# Decisions

Decisions made before build kickoff on December 2, 2026. Where this file and `BUILD_PLAN.md` disagree, this file wins. Add new decisions at the bottom with a date.

## Project

- **Repository:** public on GitHub.
- **Launch target:** December 15, 2026 (corrected from 2027 on December 2, 2026).
- **Link reviewer:** David reviews every queued link.

## Stack additions (approved)

- `vitest` for web tests: the TypeScript fiscal-year helper and the language lint.
- `ruff` for Python linting and formatting.
- `mapshaper`, run once through `npx` to simplify the community district boundaries. Not a project dependency.

## Fixes to the build plan

- **A. Review role.** Add a third database role that can only insert into `core.link_reviews` and read `core.project_links`, connected through `DATABASE_URL_REVIEW`. The rest of the web app keeps the read-only role.
- **B. Pipeline order.** link, stages, reconcile (computed from `core`), marts, forecast, revalidate. The mart views are never refreshed with numbers that failed reconciliation.
- **C. Building department filters.** Filter filings, permits and certificates at the source by new building job type. Do not filter by linked tax lots or job numbers, which would make ingest depend on linking.
- **D. Required-share channel.** The official clock and its benchmark cover city-financed homes only. Quality grades use a date order set for each channel.
- **E. Real clock.** `first_public_trace` uses only accepted links (score of 0.8 or more, or accepted by a reviewer).
- **F. Districts.** Seed all 59 community districts. Where no neighborhood names are on file, use names such as "Brooklyn Community District 10".
- **G. Counting rules table.** Add `channel` and `sources` columns so the table matches `seeds/counting_rules.yaml` exactly.
- Fix the `job_filing_name` typo for `dob_now_certificates` in `seeds/datasets.yaml` once the column is confirmed.
- Add a file-download loader for sources not on the Open Data portal, such as the Housing Database.
- Add a `dbmate up` step to the nightly workflow.

## Data and method

1. **Projects not yet started.** Land use and environmental review records become candidate projects (ids such as `zap-<id>`) when the housing agency or the Housing Development Corporation is the applicant or lead agency, or when the record is flagged for inclusionary housing. Their home counts are estimated from proposed homes and labeled "estimated". They feed the pipeline conveyor, early-stage flags, the forecast's open projects and drop-out rates.
2. **Unknown channel:** launch only if homes with channel `unknown` are under 10 percent of homes started since Fiscal Year 2022.
3. **Match rates for launch:** at least 85 percent of new construction buildings linked to a new building job, and at least 70 percent graded A or B.
4. **Occupied date until fill dates are observed:** finished plus 210 days, labeled estimated. Switch to our own observed median once at least 30 fills are recorded.
5. **Finished and occupied layers:** the headline counts only homes started since July 1, 2026, so each layer nests inside the one before. A context line shows all homes finished in each year, comparable with the Mayor's Management Report.
6. **Down payment assistance:** left out of the headline and shown as its own flagged slice ("the city's own count would add X"). Included in reconciliation.
7. **Reconcile gate:** check the three most recent complete fiscal years of total starts. Stop the run above a 10 percent difference; warn between 3 and 10 percent. If a gap can't be closed, bring the numbers to David rather than change the threshold.
8. **Expected to date:** uses the production dataset's own last-updated date, not today's date, and the tile says so.
9. **Reforms:** `seeds/reforms.yaml` lists the five reform targets from `seeds/published_benchmarks.csv`, each with its start date and source.
10. **Numbers entered by hand:** Claude Code drafts seed files from the cited documents for capital funding by fiscal year, the real estate board's quarterly filing counts and the 2030 district targets in the Fair Housing Growth Strategy. David checks them. If capital by fiscal year isn't published cleanly, drop the funding switch from the forecast.

## Scope for the December 15, 2026 launch (decided December 2, 2026)

All four cuts in section 13 of `BUILD_PLAN.md` apply to the launch version:

1. The Neighborhoods map becomes a sortable table. Fast Track districts are marked in the table.
2. The Fuel screen becomes a small table.
3. The forecast runs the `as_is` scenario only. The reform scorecard still shows each reform's target and status.
4. The required-share forecast shows history only.

Never cut: definitions, a source and as-of date on every number, the reconcile step.

Schedule: Milestone 1 December 2–3; Milestone 2 December 4–7 with link review December 6–8; Milestones 3 and 4 December 8–9; Milestone 5 December 10; Milestones 6 and 7 December 10–12; Milestone 8 December 12; Milestone 9 December 13–14; launch December 15.

## Sources (decided December 2, 2026, milestone 1)

- Every identifier in `seeds/datasets.yaml` was confirmed against the portal's metadata. `review_projects` is `gezn-7mgk`; `did2-qzw3` is the locations dataset.
- Dropped `dob_now_permits` and `dob_legacy_permits`. First permit dates come from `dob_now_filings.first_permit_date` and `housing_database.datepermit`.
- Added `condo_billing` (`p8u6-a6it`) to map condominium billing lots to base lots; `condo_units` maps unit lots.
- The Housing Database is on the Open Data portal, so no file-download loader is needed.
- `job_filing_name` is the real column name in `dob_now_certificates`; the earlier typo fix is withdrawn.
- Large datasets keep only the columns listed under `select`, to fit within database storage limits.
- The housing agency's production data runs through June 30, 2026 (dataset updated September 30, 2026). How the launch headline presents this is decided in milestone 4.
- Unchanged rows in `raw.records` are never rewritten, so storage stays flat across nightly runs (measured 550 megabytes after repeated full loads; Neon's free plan allows 1 gigabyte per project). `last_seen_at` is the last time a row arrived new or changed. A full load sets `missing_since` on rows the source no longer has; a row is current when `missing_since` is null.
