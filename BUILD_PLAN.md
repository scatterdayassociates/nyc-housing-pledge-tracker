# Build plan: Housing Pledge Tracker

This plan is written for Claude Code. Put it, `CLAUDE.md` and the `seeds/` folder in the root of a new GitHub repository. Then work through the milestones in section 10 in order. Each milestone has a prompt to paste and a checklist that says when it is done.

Code names (tables, columns, files, dataset fields) keep their literal spellings. Everything a person reads spells terms out in full.

---

## 1. Version one scope

**In:**

- Eight screens plus a How We Count page, a method page and a private admin review page.
- Both channels: `city_financed` homes (city loan) and `required_share` homes (required by a tax incentive or zoning rule, no city loan).
- Project history for projects started since January 1, 2014, which is what the housing agency's production data covers.
- A forecast for Fiscal Years 2027 through 2036 with three reform scenarios.

**Later:**

- Land Inventory Fast Track sites that appear in no dataset yet (manual entry).
- The separate 200,000 preservation goal beyond a simple counter.
- Accounts, email alerts and public comment features.

---

## 2. Stack and why

| Need | Choice | Why it fits | Fallback |
| --- | --- | --- | --- |
| Web hosting | Vercel | Already available; a preview site for every branch | None needed |
| Production database | Neon Postgres, added through the Vercel integration | Serverless, nothing to run, database branches for previews | Docker Postgres on a small server |
| Local database | Postgres 16 in Docker Compose | Works offline, free, same engine | A Neon development branch |
| Data pipeline | Python 3.12 with uv, run by GitHub Actions | Strongest tools for fuzzy matching and simulation; scheduled runs with stored secrets; long runs are fine | Vercel Cron for small jobs only |
| Migrations | dbmate with plain files | One small program, works for both languages | Drizzle migrations |
| Web data access | The `postgres` client in server components, reading `mart` views through a read-only role | Tiny, fast, no extra layer | Drizzle |
| Charts | Observable Plot | Short code for bars, lines, bands and swim lanes | D3 directly for the conveyor |
| Map | d3-geo drawing community district boundaries from a static GeoJSON file (geographic data in JavaScript Object Notation) | No map tiles, no keys | MapLibre if street detail is needed |
| Page refresh | Next.js on-demand revalidation, called once a night by the pipeline | Pages stay static and fast | Time-based revalidation every 24 hours |
| Admin protection | Basic-auth middleware on `/admin` plus Vercel deployment protection on previews | No account system needed | An authentication service later |

Think of it like a newspaper: the pipeline is the overnight press run, Neon is the printing plate, and Vercel hands out copies all day without reprinting.

---

## 3. How data flows each night

1. GitHub Actions starts the pipeline at 3 in the morning Eastern time (cron `0 8 * * *` in Coordinated Universal Time; shift by an hour in summer if it matters).
2. **Ingest:** pull every dataset in `seeds/datasets.yaml` into `raw.records`, and load the hand-checked seed files into `core`.
3. **Link:** match records from different sources into one record per project.
4. **Stages:** turn matched records into dated milestones and stage spans.
5. **Marts:** refresh the materialized views the web app reads.
6. **Forecast:** run the simulations and write ranges by fiscal year.
7. **Reconcile:** compare our totals with the Mayor's Management Report. Stop the run if they differ by more than 5 percent, so the site never shows a fresh but wrong number.
8. **Revalidate:** call the web app's `/api/revalidate` route with a shared secret so pages rebuild.

---

## 4. Data model

Three schemas: `raw` for landing, `core` for cleaned and linked data, `mart` for what the site reads.

```sql
create schema if not exists raw;
create schema if not exists core;
create schema if not exists mart;

-- Latest copy of every source row, one table for all datasets.
create table raw.records (
  dataset_key   text not null,            -- key in seeds/datasets.yaml
  record_key    text not null,            -- source row id, or a hash of the row
  payload       jsonb not null,
  payload_hash  text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  primary key (dataset_key, record_key)
);

-- History only for datasets marked track_changes: true (lotteries, land use status).
create table raw.record_history (
  dataset_key  text not null,
  record_key   text not null,
  changed_at   timestamptz not null default now(),
  payload      jsonb not null
);

create table core.counting_rules (
  rule_id      text primary key,
  program      text not null,
  counts       text not null check (counts in ('yes','no','city_counts_no_new_home')),
  counts_when  text,
  confidence   text not null check (confidence in ('high','medium_high','medium','low')),
  basis        text not null,
  last_checked date not null
);

create table core.projects (
  project_id          text primary key,     -- 'hpd-<project_id>' for housing agency projects
  name                text,
  borough             smallint,             -- 1 Manhattan, 2 Bronx, 3 Brooklyn, 4 Queens, 5 Staten Island
  community_district  smallint,             -- borough digit plus district, for example 310
  council_district    smallint,
  channel             text not null check (channel in ('city_financed','required_share','unknown')),
  rule_id             text references core.counting_rules(rule_id),
  path                text not null check (path in ('rezoning','as_of_right','unknown')),
  public_land         boolean,
  is_new_construction boolean not null,
  quality_grade       char(1) check (quality_grade in ('A','B','C')),
  total_homes         int,
  counted_homes       int,
  homes_0_30_ami      int,                  -- income band columns mirror the source
  homes_31_50_ami     int,
  homes_51_80_ami     int,
  homes_81_120_ami    int,
  homes_121_165_ami   int
);

create table core.buildings (
  building_id   text primary key,           -- 'hpd-<building_id>'
  project_id    text not null references core.projects(project_id),
  bin           text,
  bbl           text,                       -- 10 digits
  base_bbl      text,                       -- condominium billing lots mapped to the base lot
  address       text,
  counted_homes int
);

create table core.project_links (
  project_id   text not null references core.projects(project_id),
  dataset_key  text not null,
  record_key   text not null,
  method       text not null,              -- bin, bbl, review_number, name_match, address
  score        numeric not null,
  status       text not null check (status in ('auto','queued','accepted','rejected')),
  primary key (project_id, dataset_key, record_key)
);

-- The only table people edit, through /admin/review.
create table core.link_reviews (
  dataset_key  text not null,
  record_key   text not null,
  project_id   text not null,
  decision     text not null check (decision in ('accept','reject')),
  reviewer     text not null,
  decided_at   timestamptz not null default now(),
  note         text
);

create table core.milestones (
  project_id   text not null references core.projects(project_id),
  building_id  text,
  milestone    text not null,              -- see section 7
  occurred_on  date not null,
  dataset_key  text,
  record_key   text,
  is_estimated boolean not null default false
);

create table core.stage_spans (
  project_id  text not null references core.projects(project_id),
  stage       text not null,
  entered_on  date not null,
  exited_on   date,
  is_open     boolean not null
);

create table core.targets (
  metric       text not null,              -- new_affordable, deeply_affordable, homeless, city_financed
  fiscal_year  smallint,                   -- null for decade totals
  value        int not null,
  kind         text not null check (kind in ('published','interpolated','derived')),
  note         text,
  source_url   text
);

-- Keep every report's figure: past years get revised in later reports.
create table core.official_indicators (
  fiscal_year  smallint not null,
  indicator    text not null,
  value        numeric not null,
  unit         text not null,
  report       text not null,              -- which report, so vintages can be compared
  source_url   text not null,
  note         text
);

create table core.districts (
  community_district smallint primary key,
  borough            smallint not null,
  name               text not null,
  fast_track         boolean not null default false,
  target_total_2030      int,              -- from the Fair Housing Growth Strategy, entered by hand
  target_affordable_2030 int
);

create table core.published_benchmarks (
  measure     text not null,
  value_low   numeric,
  value_high  numeric,
  unit        text not null,
  value_text  text not null,               -- the published wording
  kind        text not null,               -- current, target, finding
  source      text not null,
  source_url  text not null,
  note        text
);
```

Materialized views in `mart` (Claude Code writes them in milestone 4 and 5):

| View | One row per | Feeds |
| --- | --- | --- |
| `mart.scoreboard_fy` | fiscal year, channel, rule confidence | Scoreboard, ramp chart |
| `mart.progress_to_date` | single row | Scoreboard headline |
| `mart.pipeline_now` | stage | Pipeline conveyor |
| `mart.stage_benchmarks` | stage, path, project type | Bottlenecks, method page |
| `mart.bottleneck_flags` | stage | Bottleneck radar |
| `mart.forecast` | scenario, fiscal year, channel | Forecast band |
| `mart.reform_scorecard` | reform | Reform scorecard |
| `mart.district_progress` | community district | Neighborhoods map |
| `mart.project_timeline` | project, milestone | Swim lanes, project page |
| `mart.fuel` | fiscal year | Fuel screen |
| `mart.meta` | source | As-of dates in every tile footer |

Two notes the data forces on us:

- **Deeply affordable homes** (60 percent of Area Median Income or less) cannot be counted exactly. The source bands are 0 to 30, 31 to 50 and 51 to 80 percent. Show a range: the lower bound is the first two bands, the upper bound adds the third.
- **Homes for formerly homeless households** are not in the project-level open data. Use the Mayor's Management Report figures, which arrive twice a year, and say so on the tile.

---

## 5. Sources

`seeds/datasets.yaml` lists every source with its role, identifier, filters and the keys used to link it. Before writing any loader:

1. Read each dataset's metadata at `https://data.cityofnewyork.us/api/views/<identifier>.json` and confirm the column names you will use.
2. Resolve every entry whose identifier is `null` through catalog search: `https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=<words>`. Write the identifier back into the file with a comment saying when it was confirmed.

Pulling rules:

- Endpoint `https://data.cityofnewyork.us/resource/<identifier>.json`, pages of 50,000 rows, ordered by `:id`, with the app token in the `X-App-Token` header.
- Incremental pulls use `$where=:updated_at > '<last success>'` where the dataset supports it; small datasets reload in full.
- Filter large building datasets at the source to new building jobs and to tax lots already in `core.buildings`.
- Hand-checked facts (targets, official indicators, counting rules, Fast Track districts, published benchmarks) load from the other files in `seeds/`.

---

## 6. Linking records into projects

This is the critical path, because FasterHousing.org will not share its linked data. Picture matching receipts from five different stores to one shopping trip using the card number, the store address and the date.

**Backbone:** the housing agency's production data by building, joined to the by-project file on `project_id`. One `core.projects` row per housing agency project.

**Tax lot clean-up:** store every borough, block and lot number as a 10-digit string. Condominium billing lots (lot numbers 7501 to 7599) map to their base lot through the Department of Finance condominium dataset. Keep both. Building Identification Numbers ending in six zeros (such as 3000000) are placeholders; ignore them.

**Matching rules, in order:**

| Rule | Match on | Time window around the start date | Score |
| --- | --- | --- | --- |
| New building job | Building Identification Number | 8 years before to 2 years after | 1.0 |
| New building job | Base tax lot | Same | 0.8 |
| Certificate of occupancy | Building Identification Number, or job number from the first rule | After the job filing | 1.0 |
| Land use application | Tax lot through the land use tax-lot file | Filed within 12 years before | 0.7, or 0.9 when project names score 85 or more in fuzzy matching |
| Environmental review | Review number on the land use application | Any | 1.0 |
| Environmental review | Tax lot | Within 12 years before | 0.6 |
| Housing Connect lottery | Tax lot or normalized address | Lottery opens within 5 years after | 0.9 |

Scores of 0.8 or more are accepted automatically. Scores from 0.5 to 0.8 go to `/admin/review`. Lower scores are dropped. Reviewer decisions in `core.link_reviews` always override automatic ones.

**Channel:** check whether the by-project file carries a planned tax benefit or program field. City loan programs mean `city_financed`. A tax benefit or zoning requirement with no city loan means `required_share`. Anything unclear is `unknown` and is listed on the method page.

**Path:** a matched land use application with a zoning map or text change means `rezoning`; otherwise `as_of_right`.

**Quality grades** (borrowed from FasterHousing.org's idea of grading each record):

- **A:** a start date, a new building job and a certificate, all in a sensible order.
- **B:** one of those missing, or matched by tax lot only.
- **C:** dates out of order, or two or more missing. Counted in totals, left out of benchmarks.

**Manual spot-check before launch:** look up 20 projects on FasterHousing.org's public pages in a browser and compare real-clock durations by hand. Investigate any gap over a year. Do not scrape the site.

---

## 7. Stages from milestones

Milestone names: `first_public_trace`, `review_filed`, `landuse_filed`, `landuse_certified`, `landuse_approved`, `started`, `nb_filed`, `first_permit`, `finished`, `final_certificate`, `lottery_opened`, `occupied`.

| Stage | Begins | Ends | Applies to |
| --- | --- | --- | --- |
| Pre-certification and environmental review | Earliest of `review_filed` or `landuse_filed` | `landuse_certified` | Rezoning path |
| Formal land use review | `landuse_certified` | `landuse_approved` | Rezoning path |
| Pre-development and financing | `landuse_approved`, or `first_public_trace` on the as-of-right path | `started` | City-financed |
| Permitting | `nb_filed` | `first_permit` | All; overlaps financing, so never added to it |
| Construction | `started` (city-financed) or `first_permit` (required share) | `finished` | All |
| Lease-up | `finished` | `occupied`; fallback `lottery_opened` plus the median fill time, marked estimated | All |

`first_public_trace` is the earliest dated record of any kind for the project. The real clock runs from it to `finished`. The official clock runs from `started` to `finished`.

---

## 8. Metrics, flags and forecast

### Scoreboard

- Started, finished and occupied homes per fiscal year, split by channel and by counting-rule confidence.
- Cumulative since July 1, 2026.
- **Expected to date** = the sum of yearly targets for finished fiscal years, plus the current year's target times the share of the year elapsed.
- **Gap** = started minus expected to date, in homes.

### Targets (in `seeds/targets.yaml`)

- Published floors: above 14,000 in Fiscal Year 2027 and above 21,000 in Fiscal Year 2031.
- Fiscal Years 2028 to 2030: straight line between those floors (15,750, 17,500 and 19,250), labeled interpolated.
- Fiscal Years 2032 to 2036: 22,500 each, labeled derived. That is the pace needed for the decade to total 200,000. Holding 21,000 flat after 2031 only reaches 192,500, which is 7,500 short. Say that plainly on the method page.

### Bottleneck flags

Five measures per stage, with starting thresholds kept in a config file so they can be tuned:

| Measure | Red when |
| --- | --- |
| Median time in stage | Above the published benchmark, or above the reform target once the target's start date passes |
| Flow ratio (homes leaving divided by homes entering, last 12 months) | Below 0.9 |
| Queue trend (homes in stage now versus 6 months ago) | Up more than 15 percent |
| Stalled share (projects past the 80th percentile with no new milestone) | Above 25 percent |
| Share of the real clock | Shown for context, never red |

A stage is flagged when two or more measures are red.

### Forecast for city-financed homes

A simulation run 2,000 times:

1. From closed stage spans since 2014 (grades A and B), build duration lists by stage and path.
2. For each open project, draw its remaining time in the current stage only from past projects that had already waited at least as long. That is the honest question: "projects that had waited this long, how much longer did they take?"
3. Projects already older than the 95th percentile for their stage count as stalled, with a drop-out chance equal to the historical share that never moved on.
4. Chain the remaining stages until `started` and record the fiscal year.
5. Add new projects each month at the past 24 months' arrival rate by path, through Fiscal Year 2036.
6. Report the 10th, 50th and 90th percentile of started homes per fiscal year.

Scenarios:

- `as_is`: today's durations.
- `reforms_full`: pre-certification capped at 180 days for projects entering after May 13, 2026; land use review 90 days in the 12 Fast Track districts from January 1, 2027; permitting 150 days shorter; lease-up 100 days.
- `reforms_half`: half of each saving.
- A funding switch scales new arrivals by the change in planned capital per fiscal year, entered by hand.

### Forecast for required-share homes

Permitted new homes in the City Planning Housing Database pipeline, times the historical counted-affordable share for similar buildings, counted at completion plus the median time to the marketing notice. The band comes from the spread of historical shares.

### Back-test

Pretend it is June 30, 2024: drop every milestone after that date and run the forecast. Pass when the real Fiscal Year 2025 and 2026 starts from our own data fall between the 10th and 90th percentiles.

### Reconcile

Compare our started totals (new plus preserved) by fiscal year with the latest report's figures in `seeds/official_indicators.csv`. Fail the nightly run above a 5 percent difference.

Past years get revised. Fiscal Year 2024 new construction was announced as 14,706 in July 2024, but the Fiscal Year 2026 report's rounded share implies about 15,900. Homes counted near the end of construction may be added to earlier years later. Keep each report's figure with its report name, reconcile against the newest, and show revisions on the method page.

---

## 9. Web app

| Route | Screen | Reads | Main components |
| --- | --- | --- | --- |
| `/` | Scoreboard | `scoreboard_fy`, `progress_to_date`, `forecast` | `ProgressLayers`, `RampChart`, `FanChart`, `SourceTile` |
| `/pipeline` | Pipeline | `pipeline_now` | `StageConveyor` |
| `/projects` | Project timelines | `project_timeline` | `Swimlane`, filters for borough, channel, path, grade |
| `/projects/[id]` | Project page | `project_timeline`, links | `Swimlane`, source links |
| `/bottlenecks` | Bottleneck radar | `bottleneck_flags`, `stage_benchmarks` | `BottleneckTile` |
| `/neighborhoods` | Neighborhoods | `district_progress` | `DistrictMap`, sortable table |
| `/reforms` | Reform scorecard | `reform_scorecard` | `ReformRow` |
| `/fuel` | Fuel | `fuel` | Bars of capital and filings |
| `/how-we-count` | How We Count | `core.counting_rules` | Rule table with confidence |
| `/method` | Method | `stage_benchmarks`, `meta` | Text, definitions, known gaps |
| `/admin/review` | Link review | `core.project_links` (queued) | Accept and reject buttons |
| `/api/revalidate` | none | none | Checks the secret, calls `revalidatePath('/', 'layout')` |

Shared components:

- `SourceTile`: value, plain-language label, source link, as-of date, and a `BestGuessMarker` when any rule behind the number is below high confidence.
- `Definition`: a word with a popover definition, fed from one glossary file.
- `RampChart`: actual bars, target diamonds, a dashed interpolated line labeled as such, and a reference line at the 20,000 average.
- `FanChart`: cumulative started homes with the 10th to 90th percentile band against the 200,000 line.

Color rules: one hue per channel; shades of that hue for started, finished and occupied; best-guess programs in a lighter shade. Always pair color with a label. Every screen works on a phone.

**Language lint:** add a test that scans text in `web/` for a blocklist of abbreviations (for example `HPD`, `DOB`, `DCP`, `AMI`, `FY`, `ULURP`, `CEQR`, `NYC`, `NYCHA` and `%`) and fails the build when one appears in user-facing text.

---

## 10. Milestones and prompts

Durations are rough guesses for part-time sessions. Linking is where the time goes. Start each milestone in plan mode, read the plan, then let Claude Code build. Commit when the checklist passes.

### Milestone 0: scaffold (about half a day)

```text
Read CLAUDE.md and BUILD_PLAN.md. Milestone 0: scaffold the repository.
Create docker-compose.yml with Postgres 16; .env.example with every variable in section 11;
dbmate migration 0001 with the schemas and tables in section 4; a uv-managed Python package
in pipeline/ with a `pipeline` command and stub subcommands ingest, link, stages, marts,
forecast and reconcile; the fiscal-year helper with tests; and a Next.js app in web/ whose
home page reads `select now()` through lib/db.ts. Add a GitHub Actions workflow that runs
pytest and the web build on pull requests. Show me the plan first.
```

Done when:

- [ ] `docker compose up -d db`, `dbmate up` and `pnpm --dir web dev` work from a clean clone
- [ ] Fiscal-year tests pass for June 30 and July 1 edges

### Milestone 1: ingestion (1 to 2 days)

```text
Milestone 1: ingestion. Load seeds/datasets.yaml. First confirm every identifier and the
columns you plan to use from each dataset's metadata, and resolve null identifiers through
catalog search; write them back with a dated comment. Build one Socrata loader: paged requests
with the app token, retries with backoff, an optional where-filter, incremental pulls on
:updated_at where supported, upserts into raw.records, and history rows for datasets marked
track_changes. Load the other seed files into their core tables. Record row counts and the
last success time per dataset in a table that mart.meta will read. Show me the plan first.
```

Done when:

- [ ] A full run finishes, and a second run fetches only changed rows
- [ ] Every dataset in the file has a confirmed identifier or a note explaining why not
- [ ] Seed tables match the files exactly

### Milestone 2: linking (2 to 4 days, the critical path)

```text
Milestone 2: linking, following section 6 exactly. Build core.projects and core.buildings from
the housing agency production files, the tax-lot clean-up including condominium billing lots,
each matching rule as its own tested function, scoring, automatic acceptance, the review queue
and quality grades. Write 10 hand-checkable fixture projects with expected matches into
pipeline/tests/fixtures. Produce a short report: match rates by source and grade counts.
Show me the plan first.
```

Done when:

- [ ] Every rule has a test, and all fixtures pass
- [ ] The report shows match rates for new construction buildings started since 2014 by source, and the share graded A or B
- [ ] Reviewer decisions override automatic matches on rerun

### Milestone 3: stages and benchmarks (1 to 2 days)

```text
Milestone 3: stages. Derive core.milestones and core.stage_spans using section 7. Build
mart.stage_benchmarks with median and 80th percentile days and counts by stage, path and
project type, excluding grade C. Compare against seeds/published_benchmarks.csv and print
each comparison. Show me the plan first.
```

Done when:

- [ ] Official-clock and real-clock medians are computed and printed beside the published FasterHousing.org figures (2.4 and 9.7 years)
- [ ] Every large gap against a published benchmark has a written explanation in the method notes

### Milestone 4: scoreboard views and reconciliation (about 1 day)

```text
Milestone 4: build mart.scoreboard_fy, mart.progress_to_date, mart.pipeline_now,
mart.district_progress, mart.project_timeline, mart.fuel and mart.meta, and the reconcile
command from section 8. Every count carries rule_id and confidence. Show me the plan first.
```

Done when:

- [ ] Our started totals for Fiscal Years 2022 to 2026 sit within 5 percent of the official figures
- [ ] Fiscal Year 2026 new construction starts land near the official 13,121

### Milestone 5: forecast and flags (2 to 3 days)

```text
Milestone 5: the forecast, scenarios, back-test and bottleneck flags from section 8, using
numpy only. Write mart.forecast, mart.bottleneck_flags and mart.reform_scorecard. Put flag
thresholds and scenario settings in a config file. Show me the plan first.
```

Done when:

- [ ] The back-test passes, or its miss is explained and the method adjusted
- [ ] All three scenarios produce ranges for every fiscal year through 2036

### Milestone 6: web screens, part 1 (about 2 days)

```text
Milestone 6: build the Scoreboard, Pipeline, Project timelines, Project page and How We Count
screens from section 9, with SourceTile, BestGuessMarker, Definition, RampChart and FanChart.
Follow the writing rules in CLAUDE.md and add the language lint test. Show me the plan first.
```

Done when:

- [ ] Every number shows a source and an as-of date
- [ ] The language lint passes
- [ ] Pages work on a phone-sized screen

### Milestone 7: web screens, part 2 (2 to 3 days)

```text
Milestone 7: build the Bottleneck radar, Neighborhoods, Reform scorecard, Fuel, Method and
admin review screens, the basic-auth middleware for /admin, and the /api/revalidate route.
Show me the plan first.
```

Done when:

- [ ] Accepting or rejecting a link in `/admin/review` changes the next pipeline run
- [ ] The Fast Track districts are outlined on the map

### Milestone 8: deploy and schedule (about 1 day)

```text
Milestone 8: production. Write the nightly workflow from section 11, the read-only database
role for the web app, and a README section with the setup steps. Do not put secrets in files.
Show me the plan first.
```

Done when:

- [ ] A manual run of the nightly workflow loads Neon, passes reconcile and refreshes the live site
- [ ] The site footer shows the last successful run time

### Milestone 9: review and launch (1 to 2 days, with people)

```text
Milestone 9: prepare launch. Generate a review checklist covering accuracy, wording, accessibility
and phone layout; list the 20 projects for the manual FasterHousing.org spot-check with our
durations beside empty columns for theirs; and draft the method page's "known gaps" section.
```

Done when:

- [ ] The spot-check is done by hand and differences over a year are explained
- [ ] A housing researcher, an advocate, a reporter and a city staffer have reviewed the site

---

## 11. Deployment and operations

**Environment variables**

| Variable | Used by | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Pipeline | Neon direct connection string, read and write |
| `DATABASE_URL_READONLY` | Web app | Neon pooled connection string for the read-only role |
| `SOCRATA_APP_TOKEN` | Pipeline | Free token from the Open Data portal |
| `REVALIDATE_SECRET` | Both | Shared secret for `/api/revalidate` |
| `SITE_URL` | Pipeline | Production web address |
| `ADMIN_PASSWORD` | Web app | Basic auth for `/admin` |

**Setup steps**

1. Create the GitHub repository and push this kit.
2. Import the repository into Vercel with `web/` as the root directory.
3. Add Neon from the Vercel Marketplace. The integration adds connection strings to the Vercel project.
4. Run `dbmate up` against Neon with the direct string, then create the read-only role.
5. Add `DATABASE_URL`, `SOCRATA_APP_TOKEN`, `REVALIDATE_SECRET` and `SITE_URL` as GitHub Actions secrets.
6. Run the nightly workflow once by hand, then leave the schedule on.

**Nightly workflow outline**

```yaml
name: nightly
on:
  schedule: [{ cron: "0 8 * * *" }]
  workflow_dispatch: {}
jobs:
  pipeline:
    runs-on: ubuntu-latest
    timeout-minutes: 120
    env:
      DATABASE_URL: ${{ secrets.DATABASE_URL }}
      SOCRATA_APP_TOKEN: ${{ secrets.SOCRATA_APP_TOKEN }}
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v5
      - run: uv run --project pipeline pipeline ingest --all
      - run: uv run --project pipeline pipeline link
      - run: uv run --project pipeline pipeline stages
      - run: uv run --project pipeline pipeline marts
      - run: uv run --project pipeline pipeline forecast
      - run: uv run --project pipeline pipeline reconcile
      - run: >
          curl -fsS -X POST "${{ secrets.SITE_URL }}/api/revalidate"
          -H "x-revalidate-secret: ${{ secrets.REVALIDATE_SECRET }}"
```

**Monitoring:** GitHub emails on a failed run. The reconcile step stops bad data before the site refreshes, so yesterday's correct numbers stay up. The footer's last-run time tells readers how fresh the data is.

**Costs:** free plans may cover the start. Keep `raw` small by filtering building datasets at the source, and check current Neon, Vercel and GitHub Actions limits before launch.

---

## 12. Testing and validation

- Unit tests: fiscal-year helper, tax-lot clean-up, every matching rule, stage derivation, flag thresholds.
- Fixtures: 10 hand-checked projects with expected links and milestones.
- Reconcile against the Mayor's Management Report every night.
- Back-test the forecast.
- Manual spot-check of 20 projects against FasterHousing.org's public pages.
- Accessibility: keyboard use, color contrast, labels beside every color.
- Language lint on all user-facing text.

---

## 13. If time runs short, cut in this order

1. The map on Neighborhoods becomes a sortable table.
2. The Fuel screen becomes a small table.
3. Reform scenarios drop to `as_is` only.
4. The required-share forecast shows history only.

Never cut: definitions, a source and as-of date on every number, the reconcile step.

---

## 14. Seed files in this kit

| File | Contents |
| --- | --- |
| `seeds/datasets.yaml` | Every source with identifier, role, filters and link keys |
| `seeds/counting_rules.yaml` | The 12 best-guess counting rules with confidence and basis |
| `seeds/targets.yaml` | Decade goals and the yearly ramp, each labeled published, interpolated or derived |
| `seeds/official_indicators.csv` | Mayor's Management Report figures for Fiscal Years 2022 to 2027 and other published totals |
| `seeds/fast_track_districts.csv` | The 12 Affordable Housing Fast Track districts |
| `seeds/published_benchmarks.csv` | Stage times and findings from published reports, for validation |
