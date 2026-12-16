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

## Linking (decided December 3, 2026, milestone 2)

- **Review queue name boost (approved by David).** An environmental review matched by tax lot scores 0.9 (automatic) when its name matches the project's name or address at 85 or more, the same boost the build plan gives land use applications; otherwise 0.6. This moved 225 clearly correct links out of the queue (719 to 494).
- **Two rules added from discovery.** `housing_database_id`: the Housing Database's `hpd_id` ("project id/building id") names the building directly, score 1.0. `job_number`: a filing in another job source with the same job number as an accepted job, score 1.0.
- **Certificates with no linked job** must be issued on or after the start date less two years, so certificates for an older building at the same number are not linked.
- **Not linked by tax lot:** citywide land use applications, withdrawn land use applications, ended reviews, and applications or reviews touching more than 50 tax lots (area-wide rezonings).
- **Newer filing system:** one record per job, the initial filing (`-I1`), with the earliest filing and permit dates across the job's documents.
- **Building keys** are `hpd-<project id>-<building id>`: the production data repeats a building id under every project that financed the building.
- **Channel and counting rule** come from `program_group` and `planned_tax_benefit`. Multifamily Finance and Small Homes are `city_financed_new`. Multifamily Incentives are `tax_incentive_421a_485x` (421-a, 485-x), `office_conversion_467m` (467-m) or `inclusionary_housing` (anything else). Homeowner Assistance new construction is `down_payment_assistance`. Preservation projects get a channel and no rule. `counted_homes` keeps the source's figure for every project; the pledge views filter on new construction and the rule.
- **Confidential records:** 1,203 new construction records under the Homeowner Assistance Program have no address and one home each (down payment assistance). They are reported separately and left out of match rates.
- **Path** is `rezoning` when an accepted land use link has a zoning map (ZM) or zoning text (ZR) action, including text amendments.
- **Candidate projects** (data item 1) come only from records with no live link (automatic, accepted or queued) and not on the tax lot of any housing agency building, preservation included. They must have a date on or after January 1, 2014, and withdrawn or terminated records are skipped. Names and descriptions naming preservation programs mark them as not new construction.
- **Grade C buildings** are mostly required-share buildings with no new building job and no certificate, likely built under alteration permits, which ingestion leaves out (fix C). They count in totals and are left out of benchmarks.
- **Review until the admin page exists:** `pipeline review` writes `pipeline/reports/review_queue.csv` (not committed). David fills in the `decision` column, and `pipeline review --apply <file>` saves the decisions to `core.link_reviews`. The next `pipeline link` applies them, and they override automatic statuses on every run after.

## Link review criteria (decided by David, December 8, 2026)

Applied to the 494 links queued by milestone 2. They stand for every later review, including on the admin review page.

- **Test:** accept a land use application or environmental review when its description explicitly says housing is being built, or when the designation it seeks is for housing. Otherwise reject.
  - **Housing explicitly mentioned:** housing, affordable housing, dwelling units, residential units or buildings, apartments, senior or supportive housing, inclusionary housing, or a count of homes, including the sources' shorthand ("HSG", "RESD'L", "DU").
  - **Designation for housing:** a rezoning to a residential district (R1 through R10, including mixed manufacturing-residential districts), Urban Development Action Area designation, disposition of residential city property, a Mitchell-Lama plan, a Large Scale Residential Development, or the inclusionary housing flag.
- **Doesn't count:**
  - "Housing" inside an agency or company name, such as the Department of Housing Preservation and Development as applicant, or a housing development fund company applying for a plaza change.
  - A residential district named only as the existing zoning.
  - "Residential" mentioned as context for something else, such as a ferry, a water facility, a shelter contract or a food store.
- **Preservation of existing homes** (tax exemptions, moderate rehabilitation, debt extensions on other buildings sharing a lot with a new project): reject. Accepting would start a new building's timeline at an unrelated filing.
- **Procedural actions** (chair certifications, waterfront access certifications, transit easements, floor area transfers, minor modifications) that don't mention housing: reject, even when they belong to the same development.
- **How the 494 were decided:**
  - David decided 11 by hand as the guide.
  - Claude applied the rule to the rest; it agreed with all 11 of David's.
  - David then decided 29 more on Claude's recommendation: the 7 preservation rows as rejects, and as accepts the projects' own approvals whose text says only "mixed-use", plus 2 environmental reviews whose land use application was accepted.
- **Audit trail:**
  - `core.link_reviews` records each decision's reviewer: "David" (40 decisions) or "Claude, applying David's rule (December 8, 2026)" (476).
  - `pipeline/reports/review_queue_scored.csv` gives the reason for every row. It isn't committed.
  - The latest decision for a link always wins, so any row can be changed by applying a corrected file.
- **Result:** the queue went from 494 to 0, and new construction projects on the rezoning path went from 92 to 196.

## Stages and benchmarks (decided December 8, 2026, milestone 3)

- **Milestones come from accepted links only** (decision E). The exceptions are `started` and the completion half of `finished`, which come from the production data.
  - **Finished** is the earlier of the first certificate of occupancy (temporary or final) and the building completion date.
  - **Approved** is the land use approval date, or the completion date of a completed application, because approval dates are rarely published.
  - **Land use filing** is only the filing date itself; it is published for few applications, so pre-certification usually starts at the environmental review.
- **The built job.** When a building has several new building jobs (265 buildings, 7 percent), permitting and construction use the job that produced the building:
  1. the job named on its first certificate of occupancy;
  2. otherwise, the latest job filed by the time it finished, not withdrawn, preferring one with a permit.
  
  The first public record still counts every accepted link's date, so an earlier job that stalled remains the start of the real clock.
- **Spans** are written for new construction only, at building level for permitting, construction, lease-up and the clocks, and at project level for the land use stages and pre-development.
  - **Open span:** begun and not ended. When a later milestone shows the project moved on, the missing end is a gap in the record, and no span is written.
  - **Dates out of order:** a span that ends before it begins is counted in the report, not written.
  - **No earlier record:** an as-of-right pre-development span whose first record is the start itself is skipped.
- **Official clock: city-financed only** (decision D). 740 required-share buildings have a start date (the notice of intent to market) after they finished.
- **Project type** in `mart.stage_benchmarks` means channel. The view counts closed spans of new construction graded A or B, using the building's own grade for building stages, and leaves out candidates and down payment assistance.
- **Occupied** is finished plus 210 days, labeled estimated (decision 4). That makes lease-up and "first public record to occupied" not yet comparable with published figures.
- **Large gap:** our median falls outside the published range by more than a quarter of the nearest bound, with at least 20 closed spans. Each large gap is explained in `docs/method-notes.md`, under a heading naming the measure's key.
  - Results on December 8, 2026:
    - official clock 2.5 years against 2.4 (close)
    - real clock 4.8 years against 9.7 (explained)
    - pre-certification 231 days against about 730 (explained)
    - pre-development 1.7 years against 5 to 7 (explained)
    - formal land use review, permitting, and construction after permits: close
  - A missing explanation prints a warning but doesn't stop the run; reconcile is the gate.

## Scoreboard views and reconciliation (decided December 8 and 9, 2026, milestone 4)

- **Headline as-of date (David's choice; amends decision 8).**
  - "Expected to date" and the gap are measured at the last day the housing agency's production data covers: the end of the calendar quarter holding the latest project start date, no later than the dataset's update date (`core.production_data_through()`).
  - The data published September 30, 2026 cover starts through June 30, 2026, the day before the pledge began. Until the data reach July 1, 2026, the headline's status is "awaiting data", and expected to date and the gap are left empty.
  - The headline then shows Fiscal Year 2026 as the year-before baseline: 12,950 homes under the pledge's counting rules, or 13,121 in the city's own count, which adds 171 down payment assistance homes.
- **Hand-entered seeds (David's choice).** Capital by fiscal year, the real estate board's filing counts and the 2030 district targets are drafted in milestone 7 with the Fuel and Neighborhoods screens. Their columns join `mart.fuel` and `mart.district_progress` then.
- **Fiscal years in SQL.** `core.fiscal_year(date)` is the one SQL helper, with `core.fiscal_year_start` and `core.fiscal_year_end` for a year's first and last days. They are tested against the Python helper for every day from 2013 to 2037, and nothing else in SQL computes fiscal years.
- **Preservation in the views.** Preservation projects have no rule in `core.projects`. The views label them `preservation`, the rule in `seeds/counting_rules.yaml` that counts "no", so each fiscal year in `mart.scoreboard_fy` adds up to the report's total and the separate 200,000 preservation goal gets a simple counter.
- **Two kinds of "finished".**
  - The pledge layers use our definition (the earlier of the first certificate and the agency's completion date) for homes started since July 1, 2026.
  - The context line, all homes completed each year, uses the agency's completion date, which matches the Mayor's Management Report exactly for Fiscal Years 2023 to 2026, and within 55 homes for 2022.
- **Newest report wins.** Each official figure is compared with the newest Mayor's Management Report that gives it, ranked by the fiscal year in the report's name, with the preliminary edition below the full one. Other documents rank below every edition. Older figures stay in `mart.reconciliation` as revisions for the method page and never gate a run.
- **Rules behind every count.** Rows for one rule carry `rule_id` and `confidence`. Rows that add up several rules carry `rule_ids` and `lowest_confidence`, so the best-guess marker shows when any rule behind a number is below high confidence.
- **Reconcile result on December 9, 2026.**
  - Our started totals, new and preserved, equal the report's for every Fiscal Year from 2022 to 2026, and Fiscal Year 2026 new construction is exactly 13,121.
  - The gate covers Fiscal Years 2024 to 2026, and the share with an unknown channel is 0 percent.
  - The July 2024 announcement's 14,706 new construction starts for Fiscal Year 2024 is 1,071 below our 15,777, which is consistent with the later report's 60 percent share. It is shown as a revision.
- **`pipeline marts` refuses to run** when there's no reconciliation on record or the last one stopped. `pipeline stages` still refreshes `mart.stage_benchmarks` for its own report, because it holds durations, not counts.
- **Pipeline now** counts open stage spans on the refresh date. Certificates, land use and review records are current, but starts are known only through the production data's last day, so projects that started after it still count as in an earlier stage.
- **Fuel** counts citywide residential new building jobs (proposed homes above zero, withdrawn jobs left out) filed or first permitted since Fiscal Year 2014. A job in several sources counts once, with its earliest dates and the Housing Database's proposed homes. The building department's filings are current; the Housing Database runs through June 2026.
- **Seed reload fix.** Counting rules are updated in place rather than deleted and reinserted, so `pipeline ingest --all` can reload seeds while projects refer to the rules. Before this fix, every nightly run would have failed at the seed step.

## Forecast and bottleneck flags (decided December 10, 2026, milestone 5)

1. **Required-share homes: a past-pace range (David's choice; amends launch scope item 4).** Required-share starts are simulated at the pace of the 24 months before the as-of day (number of projects and their sizes), with year-to-year swings, and no pipeline model. They are added to the city-financed band run by run, so the fan chart compares all homes with 200,000. The label reads "if the past two years' pace continues".
2. **Arrivals are counted where we can see them.** `core.projects.visible_on` is the first day a project could be seen, before it started, as a candidate of its own channel: the earliest automatic or accepted link to a land use application or environmental review that the candidate rule (decision 1) watches. A city-financed project counts only records tied to the housing agency (filed by it or the Housing Development Corporation, or led by it). A private application flagged for inclusionary housing makes a required-share candidate, so it cannot show a project as city-financed before it starts. Without this, the back-test would count those projects as city-financed from the future, which the live run can't. City-financed new construction homes started in Fiscal Years 2014 to 2026 (452 projects, 69,827 homes) split as follows:

   | How the project first became visible | Projects | Homes | Share |
   |---|---|---|---|
   | A housing agency record before the start | 253 | 32,944 | 47.2 percent |
   | Only a private land use application flagged for inclusionary housing (all on the rezoning path) | 39 | 7,908 | 11.3 percent |
   | Linked records before the start, none watched by the candidate rule: environmental reviews led by City Planning, the Board of Standards and Appeals and others, and private applications without the flag | 27 | 3,726 | 5.3 percent |
   | No land use application or environmental review linked at all (the explanation below) | 133 | 25,249 | 36.2 percent |

   The forecast has three arrival groups: rezoning projects (they arrive at pre-certification), as-of-right and unknown-path projects (they arrive in pre-development at their first visible record), and projects with no earlier visible record, which arrive at their start (52.8 percent of homes).
3. **Why 36 percent of city-financed homes have no land use or environmental review record.** Of the 133 projects:
   - **20 projects (3,725 homes) were missed by our matching.** A housing-agency-led review on the same block names the project but sits on another lot number, because lots are merged or renumbered for new buildings. The new rule in item 11 queues links like these for review.
   - **10 projects (2,008 homes) have only records that were rejected** under the December 8 review criteria.
   - **103 projects (19,516 homes) have no record in either source.** The share has no trend across start years (12 to 53 percent), so this isn't missing years of data. These projects needed no land use approval (as-of-right), are larger than average (median 171 homes against 109), and 91 percent filed a new building job about a year and a half before starting. The city's review database never names the Housing Development Corporation as lead agency (0 of 15,451 records), so the likeliest reason is review outside that database: by the Housing Development Corporation for bond-financed projects, or under federal rules. A manual check of about 10 against public documents would settle it. The method page says plainly that our sources can't tell.
4. **As-of day.** The forecast starts from the production data's last day (`core.production_data_through()`, June 30, 2026), the same day as the headline. Records and candidates first seen after that day are left to the simulated arrivals, so the live run and the back-test follow one procedure.
5. **Waiting times use a survival curve (replaces the build plan's 95th-percentile stall rule).** For each stage, every project that entered it since January 1, 2014 counts: those that left it, and those still waiting on the as-of day. A project's remaining time is drawn only from projects that had already waited as long, and the share of those that never left the stage in our record drops out. So a long wait lowers the chance of ever starting, smoothly, instead of at an arbitrary percentile. Grades don't filter these durations: they judge building records (jobs and certificates), while these stages use land use, review and start dates.
6. **Year-to-year swing.** The swing factors are each past fiscal year's starts against the mean of the two years before (Fiscal Year 2016 on), centered so their geometric mean is 1. Each simulated year's starts for a channel are multiplied by one factor drawn for that run and year. The factors are measured on whole years' starts, so they are applied to whole years' starts. Without the swing, a steady pace gives ranges far too narrow to hold real years: required-share starts fell from 9,543 to 6,547 homes in two years.
7. **Unknown home counts.** A pipeline project with no home estimate gets a size drawn from past projects in its arrival group. In the back-test, housing agency projects that started after June 30, 2024 are sized this way too, because their final counts weren't known on that day.
8. **Back-test (June 30, 2024, checking Fiscal Years 2025 and 2026): passed.** Every actual year is inside the 10th to 90th percentile range for city-financed, required-share and all homes. City-financed medians are 5,717 and 5,831 against actual starts of 4,592 and 6,403. Two earlier versions missed, and each fix was a correction rather than a tuning:
   - The 95th-percentile stall rule let long-waiting projects start too readily: Fiscal Year 2025 city-financed actual 4,592 was below the 10th percentile, 4,896. The survival curve (item 5) fixed it.
   - The swing applied only to new arrivals, not to the year's total, gave too narrow a range: Fiscal Year 2026's 6,403 was above the 90th percentile, 6,331. Item 6 fixed it.
   - Channel-aware visibility (item 2) then removed the back-test's knowledge of how projects later turned out.
   A future miss prints a warning and is reported on the method page; it doesn't stop the nightly run. Reconcile stays the only gate.
9. **Flags.** All measures use the 12 months to the production data's last day; the queue is compared with 6 months before that day (the last day of a month maps to the last day of the earlier month, so December 31, 2025). A measure without enough spans says "not measured" and is never red. Share of the real clock is context and never red. Settings live in `pipeline/config/model.yaml`:
   - Pre-certification and land use review: every measure. Their medians count every project, candidates included, because most recent land use reviews belong to projects that haven't started.
   - Pre-development: flow, queue and stalled share on the rezoning path only, where entries are public.
   - Permitting: median and stalled share only. Projects enter our data at their start, after permitting begins, so entries aren't seen as they happen.
   - Construction: flow and queue for city-financed buildings, which enter at their start.
   - Lease-up: "not measured" until 30 lottery fills are observed (decision 4).
   - First result, December 10, 2026: pre-development (queue up 94 percent, 33 percent stalled) and construction (median 1,141 days against about two years published, flow ratio 0.896) are flagged.
10. **Reforms.** `seeds/reforms.yaml` drafts the five reforms from the documents already cited in `seeds/published_benchmarks.csv`, for David to check. A start date is filled in only when a document states one. Today only the Fast Track review has one (January 1, 2027); the others show "no start date published". The Board of Standards and Appeals route has no source in our data and shows "not tracked in our sources", with no median. The permitting target is the published 480 days less the promised 150, so 330 days.
11. **New matching rule, `review_same_block`.** It links a housing-agency-led environmental review on the same tax block but another lot, dated within 12 years before the start, when its name matches the project's name or address at 90 or more. It scores 0.7, so every link is queued for review, never automatic. It queued 65 links on December 10. `pipeline/reports/review_queue_recommended_2026-12-10.csv` (not committed) gives a recommendation and reason for each row under the December 8 criteria: 16 accept, 43 reject (mostly neighboring buildings and preservation work), 6 for David to check. Accepted links change `visible_on` and the real clock at the next `pipeline link`.
12. **Left out at launch:** the funding switch and reform scenarios (`as_is` only), and a pipeline model for required-share homes.

## Web screens, part 1 (decided December 13, 2026, milestone 6)

1. **Project names are shown as proper names, with the source's name kept.** 2,965 of the 3,364 project names are written in all capitals. `web/lib/names.ts` turns them into title case, keeps initials with no vowels in capitals ("VBK", "TCB", "NRP"), and spells out common street words ("EXPWY" becomes "Expressway", "AVE" becomes "Avenue"). It also drops the program codes the housing agency adds after an underscore or a period: "40 WEST 167 STREET _HPS" becomes "40 West 167 Street". Eight names contain short forms, such as public housing campus names; they stay as listed, because they are names, not our wording. The project page always shows the name exactly as the source lists it. Source errors are left as they are; for example, one address shows "20-Oct" where a spreadsheet turned the house number "10-20" into a date.
2. **Charts draw in the browser** (Observable Plot), and every chart also has a "Show the numbers" table on the page, so nothing depends on the chart. The site is light mode only. Colors come from the data-visualization palette after validation: city-financed blue `#257de0`, required share orange `#f47230`, and gray for the years before the pledge. Best-guess and estimated values are drawn with diagonal hatching as well as a lighter shade, so they don't depend on color alone. The orange has a contrast of 2.88 against white, so every orange mark has a text label or a table.
3. **The project list is filtered and paged on the server,** 50 projects a page, with the filters in the address. Sending all 3,364 projects to a phone would mean about 400 kilobytes. Newest first sorts started projects by start date; projects not yet started come after, newest first record first.
4. **The 100 largest projects are built ahead of time;** the rest are built on first visit and cached until the nightly refresh. An unknown project id shows a "not found" page. Because the page streams, it returns status 200 rather than 404, as this Next.js version documents.
5. **The language lint** (`web/lib/language-lint.test.ts`) reads every source file under `app/`, `components/` and `lib/` with the TypeScript compiler. It fails on the build plan's short forms and on the percent sign in text a person reads. SQL, CSS classes and code values are skipped. Lines that must hold a source's own word carry a `language-lint-ignore` comment saying why.
6. **The December 13 link review.** 60 decisions were saved from the December 10 queue (milestone 5, item 11). David changed one row, Westchester Mews, to a reject, and approved Claude's other 59 recommendations: 16 accepts and 43 rejects. Five rows stay queued for the admin review page (milestone 7): hpd-50467, hpd-51103, hpd-52723, hpd-63122 and hpd-67200. After a rerun, candidates went from 505 to 509, and the back-test still passes. Fiscal Year 2036 range: 118,637 to 146,655 homes, middle estimate 132,296.
7. **Forecast run time fix.** The forecast saved its run time as a date, so it read midnight UTC, which is the evening before in New York. The site showed "Run December 12" for a run on December 13. Now `_clean` in `forecast_run.py` keeps a timestamp's time when it carries a time zone, with a test. The forecast's figures did not change.
8. **Checked by hand on December 13, 2026:**
   - The Fiscal Year 2026 headline: 12,950 homes, being 6,547 Multifamily Incentives Program, 6,153 Multifamily Finance Program and 250 Small Homes Program. The city's count of 13,121 adds 171 Homeowner Assistance Program homes. Both were summed again from the raw production rows, and 13,121 matches the Mayor's Management Report.
   - The forecast range on the Scoreboard against `mart.forecast`.
   - Apex Place (`hpd-63777`) against its source rows: 442 homes in 3 buildings (183, 144 and 115), started June 26, 2019. The first certificates of occupancy come before the agency's completion date of January 30, 2023, so "finished" uses them.
   - Every screen at 1,280 and 390 pixels wide: no sideways scrolling. Definitions and the project filters work from the keyboard.

## Look, title and the Methodology and Sources page (decided December 13, 2026, after milestone 6)

1. **A more executive look, at David's request.**
   - Stronger colors: a navy header, a deep blue brand color, and four accent colors for the goal tiles (violet, aqua, deep blue, magenta). The channel colors keep their validated values.
   - Wider pages: content runs to 1,600 pixels wide (`web/lib/layout.ts`).
   - Each card has a 4-pixel colored edge on its left side (`web/components/Card.tsx`).
   - The font is Inter, loaded through Next.js, in place of the system serif.
   - Text that isn't essential sits in a "Details" tray inside each card (`web/components/Tray.tsx`). Every card keeps a short source and as-of line in view; the full citation with its links moves into the tray.
2. **New title: "New York City Affordable Housing Production Tracker"** (`web/lib/site.ts`). The Scoreboard opens with a short description of Block by Block: announced May 26, 2026; 200,000 new and 200,000 preserved homes over 10 years; a proposed 22 billion dollars of housing capital over five years. It links to the Mayor's Office announcement, which is now listed in `seeds/datasets.yaml` under `manual_sources` (`block_by_block_announcement`).
3. **"How We Count" is now "Methodology and Sources," at `/methodology`.** David asked for "Methodology & Sources". The site's writing rules spell out symbols, so the ampersand is written as "and". `/how-we-count` redirects permanently to the new address.
4. **The page adds three sections above the counting rules:** what the tracker measures (two paragraphs on scope), sources and how we measure (three paragraphs), and when the missing data arrives (a table). The detailed notes in `docs/method-notes.md` join this page in milestone 7, in place of a separate method page.
5. **When missing data arrives is worked out from published schedules, not guessed.**
   - Each dataset's update frequency was read on December 13, 2026 from its New York City Open Data page: the housing agency's production data, quarterly; Zoning Application Portal and Housing Connect lotteries, monthly; Department of Buildings filings and certificates of occupancy, daily; the Housing Database, every 6 months; environmental reviews, as needed. `SCHEDULE_CHECKED_ON` in `web/lib/site.ts` records the date.
   - The next production release is projected by `nextQuarterlyRelease` in `web/lib/shape.ts` (tested): the next quarter, published the same number of days after the quarter ends as the last release. The data through June 30, 2026 came out September 30, 2026, 92 days later, so starts through September 30, 2026 are expected around December 31, 2026.
   - Homes for formerly homeless households: by January 30, 2027, the City Charter's deadline for the Preliminary Mayor's Management Report, and the full count for Fiscal Year 2027 by September 17, 2027 (decision 8).
   - Finished homes: the earliest is the pledge's first day plus the median start-to-finished time from `mart.stage_benchmarks` (874 days across 3,059 buildings on December 13, 2026), so from about November 2028.
   - Occupied dates: no fixed date. They stay estimated until 30 lottery fills have been observed (milestone 5, decision 4).
   - Each row shows only while its figure is still missing. The first three rows go when the production data reaches past June 30, 2026. The official-check row goes once `mart.reconciliation` holds an official Fiscal Year 2027 total.
6. **The Scoreboard leads with the first quarter the production data doesn't cover yet,** at David's request. A live check on December 13, 2026 found both production datasets last updated September 30, 2026, with no start dated on or after July 1, 2026. So the headline now shows:
   - Fiscal Year 2027, first quarter (July 1 to September 30, 2026);
   - the date its starts are expected: December 31, 2026, from `nextQuarterlyRelease`;
   - the year's published target (14,000) and its forecast range.

   The Fiscal Year 2026 figure, from the year before the pledge, moves into the headline's tray. Once the data reaches past July 1, 2026, the headline shows homes started and pace, as before. `fiscalQuarter` and `fiscalQuarterDays` sit in `web/lib/fiscal-year.ts` beside the fiscal-year helper, with tests.
7. **Beside the headline, what the daily and monthly sources recorded in that quarter.** `getPeriodActivity` reads these from `mart.project_timeline`:
   - homes finished: 2,299 in 48 buildings;
   - homes opened for lottery applications: 1,302 in 43 buildings;
   - homes approved in land use review: 1,821 in 9 projects not yet started, some estimated;
   - homes in projects seen for the first time: 496 in 5 projects, estimated.

   None of these is a start, and the card says so. The quarter shown is always the one after the production data's last day, so it moves forward with each release.
8. **Order and expected dates.** The Scoreboard runs: the headline row, then the two charts, then the cards still waiting for data (progress, deeply affordable, formerly homeless, preserved, down payment assistance). Each waiting card's tray opens with its expected date:
   - December 31, 2026 for figures from the production data. This date is projected; the agency publishes no fixed date.
   - By January 30, 2027 for homes for formerly homeless households: the City Charter's deadline for the preliminary report. The full year is due by September 17, 2027.

   The two deadlines are cited to the Comptroller's report page (`city_charter_report_deadlines` in `seeds/datasets.yaml`); the city's own Charter page returned "not found" on December 13, 2026. The claim that the preliminary report covers the first four months was dropped, because no cited document states it.
9. **Intro text runs the full width of the page** on every screen, with no maximum line width.
10. **Header and page layout, December 14, 2026, at David's request.**
    - The header bar shows only the house mark, which links to the Scoreboard and carries the site's name for screen readers. The site's name stays as the Scoreboard's heading.
    - The navigation links sit on the left, next to the mark. The full bar shows from 768 pixels wide. Below that, a Menu button on the left opens the same links.
    - Each page's heading has more space below it before the introduction: 24 pixels on wider screens.
    - On the Pipeline page, the "Stages as of" date moves into the legend row, so the introduction runs the full width.
    - On Methodology and Sources, every card spans the full width, one per row. Each counting rule is a single row, with its pills on the right.

## Quarterly trends, doughnuts and Neighborhoods (decided December 14, 2026, milestone 7, part 1)

David asked for production by borough, line charts of quarterly production and permits, activity by type and a few doughnuts. The request came after he read a nycuriosity.com article on the Fair Housing Growth Strategy (December 14, 2026). He chose to split the visuals across screens. This becomes milestone 7, part 1. Part 2 is planned separately and keeps the rest of milestone 7: the bottleneck radar, reform scorecard, method notes, admin link review and `/api/revalidate`.

1. **The article's own figures are not used.** It draws on the author's data pages (data.nycuriosity.com), which are not among our sources. Its examples include 43,654 homes in 2025 and the claim that 12 districts built as much as the other 47. The tracker computes its own versions from city data instead. One example: the Neighborhoods screen states how few of the 59 community districts held half the homes started in Fiscal Years 2022 to 2026 (11 on December 14, 2026).
2. **Placement.**
   - The Scoreboard gains a "Quarter by quarter" section and a "What the homes look like" section, between the fiscal-year charts and the cards still waiting for data.
   - The quarter card gains a fifth figure: homes in new building permits in the quarter. That figure covers all new homes, market-rate included, and the card says so.
   - The Neighborhoods screen carries the borough charts and the community district table. It joins the navigation.
3. **Activity by type means project milestones by step:** started, permit issued, finished, lottery opened, land use approved and new projects seen. David didn't pick a meaning, and this data was in hand.
   - The definitions are the same as the quarter card's (`getPeriodActivity`).
   - Each step's "data through" date is the latest update of its own sources.
   - Two other readings could come later:
     - program types, such as new construction compared with preservation;
     - permit job types: new buildings, alterations that add homes, demolitions. This needs the Housing Database and building department pulls widened beyond new buildings.
4. **Permits are context, not progress.**
   - `mart.permits_quarterly` uses `mart.fuel`'s job rules:
     - one job across sources;
     - its earliest permit date;
     - the Housing Database's homes and borough where it has the job;
     - no withdrawn jobs and no jobs without homes.
   - Its as-of date is the latest permit date in the data (November 30, 2026).
   - The first quarter of Fiscal Year 2027 had 9,378 homes permitted, the most since April to June 2022.
   - The permit charts replace the small Fuel table planned for launch cut 2. `mart.fuel` stays for the pipeline report.
5. **Fiscal quarters belong to the fiscal-year helper in each language.**
   - SQL: `core.fiscal_quarter`, with `core.fiscal_quarter_start` and `core.fiscal_quarter_end`.
   - Python: `pipeline.fiscal.fiscal_quarter`.
   - Web: `fiscalQuarter`.
   - The SQL and Python versions are tested against each other for every day from 2013 to 2037.
   - `core.new_building_jobs` gains each record's borough, through the tested `keys.borough_code`.
6. **One far-off value doesn't flatten a chart.** When a chart's largest value is more than twice the next, the axis stops a little above the next one (`clipCeiling`, tested). The largest value is drawn at the top with a triangle and labeled off the scale; its figure stays in the table. Today this applies to April to June 2022 (54,287 homes permitted) and to that quarter's income-restricted permits in the small charts. The site gives no reason for the spike, because no cited document explains it. The step charts share one scale.
7. **Doughnuts.** The chart guidance we follow prefers bars for comparing parts, so the doughnuts follow these rules:
   - five or six slices at most;
   - the total in the middle;
   - each part's name, homes and share printed beside the doughnut;
   - a two-pixel gap between slices;
   - a hover title on each slice;
   - a table of the numbers.

   Shares are whole percents that add up to 100, by the largest remainder. A share that rounds to zero reads "under 1 percent". The doughnuts are plain SVG drawn on the server, from the tested `doughnutArcs`, with no new package. Three sit on the Scoreboard: income band, channel and zoning path. They switch between three periods:
   - Fiscal Year 2026;
   - Fiscal Years 2022 to 2026;
   - since July 1, 2026, disabled with its expected date until the data arrive.

   One more doughnut, by borough, sits on the Neighborhoods screen.
8. **Colors.** Each borough keeps one color in every chart, and the zoning path and income bands have their own colors. The values changed on December 15, 2026 with the site's colors; see "Colors and chart look" below. Several of these colors sit below 3:1 contrast on white, so each chart prints names and figures and keeps a table.
9. **The district table waits for the pledge years.** While the production data stop before July 1, 2026, the "started since the pledge began" column is hidden rather than showing 59 zeros, and the table's notes say when it is expected. The Fair Housing Growth Strategy's 2030 targets join the table and the borough bars once they are entered. The article cites the final report (October 2026), and the seed still cites the September draft. Drafting the 59 targets from the final report, with David checking them, remains part of milestone 7.

## Colors and chart look (decided December 15, 2026, at David's request)

David asked for the dashboard's colors to match the look of the charts in the nycuriosity.com article on the Fair Housing Growth Strategy. This replaces the colors set in milestone 6 (the blue, orange and navy in "Web screens, part 1" and "Look, title and the Methodology and Sources page"). Only the look is taken from the article: none of its figures, words or marks.

1. **What the article's charts look like**, measured from the published images on December 15, 2026:
   - white chart panels with a thin warm border and a cream footer for the source and notes;
   - warm near-black type, and warm beige gridlines;
   - a sky blue, an orange and a burnt brown as the series colors;
   - numbers on axes and labels set in a monospace face;
   - bold titles in a plain sans-serif.
2. **The site's colors** (`web/app/globals.css`), each series color checked with the palette validator in light mode on white:
   - **Page and cards:** a cream page, white cards with a warm border, and a cream footer on every card that cites a source (`CardFooter` in `web/components/Card.tsx`).
   - **Type:** warm near-black, with a warm gray-brown for secondary text. Links and the "Notes and numbers" toggles are burnt brown.
   - **Header and headline card:** warm near-black, which is also the site's own color for card edges and for targets drawn on charts.
   - **City-financed homes:** sky blue. The article's own sky blue is too pale to work as a mark (lightness 0.79 and chroma 0.07, against limits of 0.78 and 0.10), so the site uses the same hue one step deeper. Its contrast on white is 2.4:1, so every chart that uses it prints names and figures and keeps a table.
   - **Required-share homes:** the article's orange, unchanged.
   - **Totals that cover both channels:** a deep blue, a darker step of the city-financed blue, as navy was before. The charts of homes started, permits, city record activity and the forecast use it.
   - **Years before the pledge:** a warm gray, neutral on purpose.
   - **Goal tiles:** deep blue, burnt brown and plum edges.
3. **Boroughs, zoning path and income bands:**
   - **Boroughs:** Brooklyn sky blue, Bronx orange, Queens burnt brown, Manhattan deep blue and Staten Island plum. All five pass the validator against every other borough, not only their neighbors, because the lines cross. Brooklyn and the Bronx, the two largest and the pair whose lines cross, take the two most different hues.
   - **Shared hues:** Brooklyn and the Bronx share hues with the two channels. Boroughs appear only on the Neighborhoods screen, which shows no channel colors.
   - **Zoning path:** deep blue for as-of-right and burnt brown for rezoning.
   - **Income bands:** one sky blue ramp, darkest for the lowest incomes. It passes the validator's ordered-palette checks.
   - **Gold was tried for a borough and dropped:** it sat too close to the orange.
4. **Numbers in charts use the system's monospace face,** as the article's do: axis ticks, end labels, off-the-scale labels, doughnut totals and legends, and ranked bar values. No font is added. Words stay in the site's sans-serif. Borough end labels put the value first, then the name.
5. **Kept from before:**
   - colored left edges on cards;
   - the gray zero line, where the article draws an orange one, because orange means required-share homes here;
   - text in text colors, never a series color.


## Fair Housing Growth Strategy targets (entered December 15, 2026, milestone 7)

David approved downloading the Fair Housing Growth Strategy final report on December 15, 2026: Fair-Housing-Growth-Strategy-Final-Report.pdf, 16,040,770 bytes, from wherewelive.cityofnewyork.us, SHA-256 `183cb1ef3e3c022b93f2499e702f7f805d5c1a45ba2a9dfbc4025f02321bce02`. The PDF stays out of the repository; the seeds cite its address.

1. **The final report replaces the September draft** everywhere the seeds cited it:
   - the `fair_housing_growth_strategy` source in `seeds/datasets.yaml`;
   - the three plan goals in `seeds/targets.yaml`. The final report states all three: 200,000 new affordable homes, about 90,000 deeply affordable and 28,000 for formerly homeless households, all on page 25.
2. **The 59 district targets are in `seeds/district_targets.csv`:** all new homes and affordable homes for each community district, with the report page (52 to 57). They load into `core.districts`. The loader refuses a file that misses a district, names one twice, names a code that is not a community district, or has an affordable target larger than the district's total (tested).
3. **How the targets were checked.** Claude drafted them from the report's borough tables on pages 52 to 57 and checked them four ways:
   - **Two readers:** two different PDF text readers agree on all 59 rows.
   - **The report's own rules:** in every row, the affordable target is 25 percent of the total, and the deeply affordable and homelessness targets follow their 30 and 50 percent rules, each within the report's rounding to the nearest 5.
   - **Appendix B:** every total matches its Appendix B inputs, the target growth rate times the district's homes in 2025, within 6 homes.
   - **Borough totals:** each borough's district targets add up to its printed total within 10.

   David checks them against the report before the milestone closes.
4. **What the report counts, and what the tracker shows beside it:**
   - **The report:** targets are five-year goals for January 1, 2026 to December 31, 2030. Progress counts new homes finished (a temporary or final certificate of occupancy), minus homes lost. The report calls the targets a shared destination, not mandates.
   - **The tracker:** it counts income-restricted homes started, by fiscal year. So the Neighborhoods screen shows the targets beside past starts, not as progress toward them, and says so in each tray.
   - **Possible later addition:** a progress column counted the report's way, affordable homes finished since January 1, 2026.
5. **Totals are added up from the district targets,** so they can differ from the report's printed totals by its rounding.
   - Citywide, the districts add up to 347,680 new homes and 86,910 affordable homes, against the report's headline 350,000 and 85,000.
   - The 12 Fast Track districts' affordable targets add up to 18,750 homes. In Fiscal Years 2022 to 2026, those districts started 689 income-restricted homes.

## Milestone 7, part 2 (decided December 15, 2026)

1. **The district map is back on Neighborhoods,** above the district table, at David's choice on December 15, 2026. It partly reverses scope item 1 of December 2: the sortable table stays as the full data view.
   - **Shapes:** the city's community district boundaries, simplified once to 4 percent of their points with shared borders kept together, so no gaps open between districts. The 73-kilobyte result is `web/data/community-districts.json`, read only on the server. Rerun this if `pipeline geo` ever rewrites the boundaries:
     `npx -y mapshaper@0.6 web/public/community-districts.geojson -simplify 4% keep-shapes -filter-fields community_district -o web/data/community-districts.json format=geojson precision=0.00001`
   - **Drawing:** d3-geo, on the server, as plain SVG, so a phone downloads no map code. mapshaper writes rings counterclockwise, which d3-geo reads as "everything but this district", so `rewindForD3` reverses any ring that covers more than half the globe (tested on all 59).
   - **Shading:** homes started in Fiscal Years 2022 to 2026, in five groups of about equal size from the income-band blues, with breaks rounded to two significant figures (tested). Districts with no homes take a light neutral.
   - **Fast Track districts:** a dark outline over a white ring, named in the legend.
   - **Links:** each district links to its table row, which is highlighted when reached, and works from the keyboard.
2. **Bottlenecks and Reforms screens** read `mart.bottleneck_flags`, `mart.bottleneck_measures` and `mart.reform_scorecard` as the pipeline writes them. A flagged stage on the Pipeline screen links to its tile.
3. **Flag color:** `--flag`, `#b42318`, with a light wash. It marks status only, never a data series, and always comes with an icon and a word. Contrast: 6.57 to 1 on white, 6.11 on the card footer and 5.58 on its wash.
4. **Navigation:** seven links no longer fit at 768 pixels, so the full bar starts at 1,024 pixels and the Menu button covers narrower screens.
5. **Method notes join Methodology and Sources.** Three new cards cover how totals are checked, how stage times are measured, and our stage times against published ones. The forecast card adds where homes come from, the back-test by channel and why about half of city-financed homes appear only at their start. Figures from one-time checks keep the date they were measured; `docs/method-notes.md` stays as the record of those checks.
   - **`mart.benchmark_comparison`** (migration 0008) holds all 26 published benchmarks. It pairs 7 of them with the stretch we measure, and a pytest checks that every pair finds its row.
   - **Comparison wording:** "within the published range"; "close" when within a quarter of a single published figure; otherwise "shorter" or "longer". "Not yet comparable" while half or more of our dates are estimated (tested).
6. **Link review page, `/admin/review`.**
   - **Password:** basic authentication against `ADMIN_PASSWORD`. The user name is saved as the reviewer, so each person signs in under their own name. With no password set, the page stays closed. `web/proxy.ts` asks for the password, and the save route checks it again rather than trusting the proxy alone. Passwords are compared in constant time.
   - **Saving:** a plain form that works without JavaScript posts to `/admin/review/decide`. The route refuses posts from other sites and takes only accept or reject, with a note under 500 characters, for a link that is still queued. It saves one row to `core.link_reviews` with the same statement the pytest checks. The next `pipeline link` applies the decision, and a later decision replaces an earlier one.
   - **Fix A, extended:** the review connection reads `core.link_review_queue` (migration 0008), not `core.project_links`, and inserts into `core.link_reviews`. That view is the one definition of the queue: `pipeline review` writes its spreadsheet from it too. Milestone 8 creates the role and its grants.
7. **Refresh route, `/api/revalidate`:** POST only, with the shared secret in the `x-revalidate-secret` header, compared in constant time. It returns 503 when no secret is set and 401 when the secret is wrong. Otherwise it expires every cached query with `revalidateTag(DATA_TAG, { expire: 0 })`. With `expire: 0`, the next visit waits for fresh figures instead of being served the previous night's, so a page never mixes two nights' numbers. The nightly workflow that calls it is milestone 8.
8. **Done-when check, December 15, 2026,** run on a scratch copy of the local database so the real queue stayed as it was:
   - `/admin/review` refused a missing or wrong password, and listed the 5 queued links with the right one;
   - a post from another site was refused;
   - a saved accept moved its link from queued to accepted at the next `pipeline link`;
   - `/api/revalidate` refused a missing or wrong secret and accepted the right one.

   The copy was then dropped. The 5 links stay queued for David: hpd-50467, hpd-51103, hpd-52723, hpd-63122 and hpd-67200.

## Production (decided December 15, 2026, milestone 8)

1. **Address:** Vercel project `nyc-housing-pledge-tracker` in the Scatterday team (Pro plan), at https://nyc-housing-pledge-tracker.vercel.app, chosen by David. Root directory `web`, Next.js, Node.js 24 (the team's other projects use 24). The GitHub repository is connected: pushes to `main` deploy to production, and other branches get preview deployments behind Vercel's standard protection.
2. **Database:** Neon `nyc-housing-pledge-tracker-db`, added through the Vercel Marketplace on the free plan (1 gigabyte, confirmed by Neon's `neon.max_cluster_size`), in the Washington region (`iad1`), next to Vercel's default function region. Neon runs Postgres 18; local and CI stay on 16.
   - **Connected to the development environment only.** The integration's owner strings (read and write) never reach a production or preview build. The site gets only the two logins below, set by script.
3. **First load: a copy of the local database,** chosen by David so that 576 review decisions, 35,543 rows of change history and the incremental resume points carry over.
   - **Method:** `pg_dump -Fc --no-owner --no-acl`, then `pg_restore` into Neon's direct string, which took 44 seconds.
   - **Checks:** all 43 tables match row for row, dbmate shows 0001 to 0008 applied, and Neon held 621 megabytes.
   - **From now on, Neon is the live database:** reviews happen on the live review page, and the local database is the development copy.
4. **Roles live in `db/roles.sql`, not a migration.** Roles belong to the whole server, so rolling a migration back in one database could not drop roles another database still uses.
   - **`web_reader`:** reads `mart` (default privileges cover later mart views) and `core.counting_rules`.
   - **`link_reviewer`:** reads `core.link_review_queue` and reads and adds to `core.link_reviews`.
   - **Tests:** `pipeline/tests/test_roles.py` checks both, and what each is refused, inside a rolled-back transaction.
   - **The nightly run reapplies the file** after any new migration.
5. **Logins and secrets: `scripts/production-secrets.sh`, run by David.**
   - **Logins:** it creates `tracker_web` (in `web_reader`) and `tracker_review` (in `link_reviewer`) with random passwords, each with a 30-second statement limit.
   - **Storage:** it stores every secret in Vercel and GitHub by pipe and prints only names, so no person or tool sees a value. Running it again changes all of them.
   - **No `channel_binding`:** the web logins' strings leave out the `channel_binding` setting from Neon's own strings, which the web app's driver does not take.
   - **`ADMIN_PASSWORD`** is set by hand in the Vercel dashboard. Until then, the live review page stays closed.
6. **Nightly run:** `.github/workflows/nightly.yml` at 08:17 UTC (3:17 a.m. in New York in winter, 4:17 a.m. in summer), one run at a time, with a 120-minute limit. It first ran at 08:00 UTC. After the first scheduled run started 10 and a half hours late, it was moved to 17 minutes past the hour, because GitHub delays scheduled runs most at the top of the hour.
   - **Steps:** migrations and role grants, then ingest, link, stages, reconcile, marts and forecast, then the site refresh.
   - **If reconcile fails,** the run stops before the marts, the site keeps its last checked figures, and GitHub emails the failure.
   - **Reports** are kept for 30 days as a run artifact.
   - **First runs, December 16, 2026:** GitHub started the scheduled run 10 and a half hours late, at 1:36 p.m. Eastern time, which GitHub can do when its runners are busy. That run took 4 and a half minutes and caught up two weeks of records. The run started by hand at 3:20 p.m. took 4 minutes, passed reconcile and refreshed the live site. Neon then held 719 megabytes.
   - **New York time:** the run sets `TZ` and `PGTZ` to `America/New_York`. Neon's server clock and GitHub's runners use Coordinated Universal Time, so without them a run in a New York evening would date the data to the next day. The first load showed this: views recomputed at 7:38 p.m. on December 15 read "December 16".
7. **Footer:** it now shows the time of the last successful run, such as "Last updated December 16, 2026, at 3:41 a.m. Eastern time". That is the last mart refresh, which happens only after reconcile passes.
8. **Incremental loads now flag rows the source has dropped (December 16, 2026).**
   - **What went wrong:** between December 2 and 16, the Department of Buildings republished its new-system job filings dataset, and the Open Data portal gave 70,787 rows new row ids. Rows are stored by that id. An incremental load fetches only changed rows and never flagged the old ids, so the first production run kept 69,764 filings twice: 54 megabytes.
   - **Effect on the site:** small. Jobs are merged by job number, so homes were not counted twice. For 4,680 filings, though, the merge could pick up a stale status or date from the old copy.
   - **The fix:** after fetching changed rows, an incremental load lists every row id the source has now (ids only, a few small pages). Like a full load, it then flags the rest as missing, and every reader skips rows flagged missing.
   - **Safeguard:** if the list is empty, or leaves out a row the same run just fetched, nothing is flagged and that dataset's load fails.
   - **First run on the development copy:**
     - new-system filings: 69,867 old copies flagged;
     - older-system filings: 163 rows the source had deleted, now flagged;
     - new-system certificates: 25.
   - **Flagged rows still take space,** as raw data keeps every row. Deleting rows flagged for a long time would reclaim it; that would change the raw-data rule, so it is not done.
