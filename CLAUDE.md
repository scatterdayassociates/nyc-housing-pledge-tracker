# Housing Pledge Tracker: project guide for Claude Code

Read this file first in every session. The full build plan is in `BUILD_PLAN.md`. Decisions in `DECISIONS.md` override the build plan where they differ.

## What we are building

A public dashboard that tracks New York City's pledge to start 200,000 new income-restricted affordable homes from Fiscal Year 2027 through Fiscal Year 2036 (July 1, 2026 to June 30, 2036). It shows progress, forecasts the rest of the decade from the project pipeline, and flags the stages where projects pile up.

## Writing rules for anything a person reads

These apply to interface text, chart labels, tooltips, the method page, README files and pull request descriptions. Code identifiers (table, column, file and variable names) are exempt.

- American English spelling.
- Spell out every acronym, abbreviation and symbol in full, every time. Write "Department of Housing Preservation and Development", "Area Median Income", "Fiscal Year 2027", "percent", "Uniform Land Use Review Procedure". Never the short forms (`HPD`, `AMI`, `FY27`, `%`, `ULURP`).
- Plain language. Explain a mechanic with an everyday comparison when it helps.
- Neutral tone. Write "behind pace by 2,000 homes", never "failing" or "crushing it".
- Every number on screen shows its source and its as-of date.
- Forecasts are ranges, never a single number.

## Stack (decided; ask before adding anything)

| Part | Choice |
| --- | --- |
| Web app | Next.js (App Router, TypeScript), Tailwind CSS, Observable Plot for charts, d3-geo for the district map. Hosted on Vercel. |
| Data pipeline | Python 3.12 managed with uv. Libraries: httpx, pandas, psycopg, rapidfuzz, numpy, pyyaml, pytest. |
| Database | Postgres. Local: Docker Compose. Production: Neon, added through the Vercel integration. |
| Migrations | Plain files in `db/migrations`, run with dbmate. |
| Schedule | GitHub Actions nightly workflow runs the pipeline against Neon, then calls the app's revalidation route. |

Ingestion runs in GitHub Actions, not in Vercel functions, because Vercel functions have time limits and some pulls are large.

## Repository layout

```
CLAUDE.md
BUILD_PLAN.md
docker-compose.yml          local Postgres
.env.example                every variable, no secrets
db/migrations/              dbmate files, numbered
seeds/                      hand-checked facts: datasets, counting rules, targets, indicators
pipeline/                   Python package
  pipeline/cli.py           entry point: ingest, link, stages, marts, forecast, reconcile
  pipeline/sources/         one module per source family
  pipeline/linking/         record matching and quality grades
  pipeline/model/           benchmarks, bottleneck flags, forecast
  tests/
web/                        Next.js app
  app/                      routes, one folder per screen
  components/               shared tiles and charts
  lib/db.ts                 read-only queries against mart views
.github/workflows/nightly.yml
```

## Commands

```
docker compose up -d db
dbmate up
uv run --project pipeline pipeline ingest --all
uv run --project pipeline pipeline link
uv run --project pipeline pipeline review            # queue to a spreadsheet; --apply <file> saves decisions
uv run --project pipeline pipeline stages
uv run --project pipeline pipeline reconcile         # stops the run when totals miss the official ones
uv run --project pipeline pipeline marts             # refuses unless the last reconcile passed
uv run --project pipeline pipeline forecast          # forecast to Fiscal Year 2036, back-test, bottleneck flags, reform scorecard
uv run --project pipeline pytest
pnpm --dir web dev
```

## Data rules

- Three database schemas: `raw` (landing), `core` (cleaned and linked), `mart` (what the web app reads).
- `raw.records` keeps the latest copy of every source row as `jsonb`, with its dataset key and first and last seen times. `raw.record_history` keeps past versions only for datasets marked `track_changes`. Never edit either by hand.
- `core` is rebuilt from `raw`, `seeds/` and `core.link_reviews`. That review table is the only one people edit, through the admin review page.
- `mart` holds materialized views refreshed at the end of each pipeline run. The web app reads only `mart` views and `core.counting_rules`.
- Count homes, not projects.
- Fiscal year: a date from July 1 of one year through June 30 of the next belongs to the fiscal year named for the later year. July 2026 is Fiscal Year 2027. One tested helper in each language does this; nothing else computes it.
- Every count carries the counting rule that produced it and that rule's confidence. Rules live in `seeds/counting_rules.yaml`.
- Some sources lack event dates we need, such as the day a lottery fills. Record status changes between nightly snapshots and date them ourselves from then on. Estimate history and label it "estimated".

## Definitions

- **Started:** the `project_start_date` in the housing agency's production data. That is the loan closing and regulatory agreement date, or the notice of intent to market for homes with no city loan.
- **Finished:** the first temporary or final certificate of occupancy, or the housing agency's building completion date, whichever comes first. Keep the final certificate date separately.
- **Occupied:** the date a building's lottery reaches "all units filled", or an estimate when that date is unknown.
- **Official clock:** started to finished.
- **Real clock:** the first public trace of a project (earliest environmental review or land use filing) to finished.
- **Channel:** `city_financed` (city loan) or `required_share` (homes required by a tax incentive or zoning rule, with no city loan).

## Guardrails

- Use only the public sources in `seeds/datasets.yaml` and the published documents cited in `seeds/`. Do not scrape FasterHousing.org or any other website. Spot-checks against other trackers are manual.
- Send the Socrata app token on every Open Data request, page politely and cache responses during development.
- Never commit secrets. Keep `.env.example` current.
- Write a test for every matching rule, every stage rule and the fiscal-year helper.
- Work one milestone at a time from `BUILD_PLAN.md`. Start each in plan mode, show the plan, then build. Commit at the end of each milestone with its acceptance checks passing.
