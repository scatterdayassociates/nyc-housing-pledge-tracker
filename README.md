# New York City Affordable Housing Production Tracker

A public dashboard tracking New York City's pledge to start 200,000 new income-restricted affordable homes from Fiscal Year 2027 through Fiscal Year 2036.

Project guide: `CLAUDE.md`. Build plan: `BUILD_PLAN.md`. Decisions that override the plan: `DECISIONS.md`.

## Run it locally

You need Docker, [dbmate](https://github.com/amacneil/dbmate), [uv](https://docs.astral.sh/uv/), Node.js 22 or later and pnpm 10.

```
cp .env.example .env        # if port 5432 is taken, change DB_PORT and the connection strings
docker compose up -d db
dbmate up
uv run --project pipeline pytest
pnpm --dir web install
pnpm --dir web dev
```

The web app reads the `.env` file in the repository root. Open http://localhost:3000.

## Production

The site runs at https://nyc-housing-pledge-tracker.vercel.app.

| Part | Where | Notes |
| --- | --- | --- |
| Web app | Vercel project `nyc-housing-pledge-tracker` (Scatterday team) | Root directory `web`, Node.js 24. Every push to `main` deploys to production; other branches get protected preview deployments. |
| Database | Neon `nyc-housing-pledge-tracker-db`, free plan, Washington region | Added through the Vercel Marketplace and connected to the project's development environment only, so the owner's connection never reaches a build. |
| Nightly run | `.github/workflows/nightly.yml` | 08:17 UTC: migrations and role grants, ingest, link, stages, reconcile, marts, forecast, then a refresh of the live site. |

**Database logins.** The web app reads through `tracker_web`, which belongs to the `web_reader` role. The review page saves decisions through `tracker_review`, which belongs to `link_reviewer`. Both roles are defined in `db/roles.sql`. The nightly run connects as the owner.

**Secrets.** No secret lives in this repository. `scripts/production-secrets.sh` creates the two logins with random passwords and stores every secret by pipe, printing only names. It reads the owner's strings from `.env.neon`, which is ignored by Git. Run it again to change every secret, then redeploy. It sets:

- **Vercel:**
  - `DATABASE_URL_READONLY` (production and preview);
  - `DATABASE_URL_REVIEW` (production);
  - `REVALIDATE_SECRET` (production).
- **GitHub Actions:**
  - secrets `DATABASE_URL`, `SOCRATA_APP_TOKEN` and `REVALIDATE_SECRET`;
  - variable `SITE_URL`.

`ADMIN_PASSWORD` is set by hand in the Vercel dashboard (project Settings, then Environment Variables, Production). Until it is set, the live review page stays closed.

**Setting it up from scratch:**

```
vercel link --yes --scope scatterday --project nyc-housing-pledge-tracker
vercel env pull .env.neon --environment development --yes     # the owner's Neon strings
# load the database: pg_dump -Fc --no-owner --no-acl, then pg_restore --no-owner --no-acl into
# DATABASE_URL_UNPOOLED from .env.neon (or run dbmate up and the pipeline on an empty database)
scripts/production-secrets.sh
gh workflow run nightly
```

**Day to day:**

- **Run the night's update by hand:** `gh workflow run nightly`, then `gh run watch`. A failed run leaves the site on its last checked figures.
- **Review links:** use https://nyc-housing-pledge-tracker.vercel.app/admin/review. Neon is the live database, so decisions saved in the local database no longer reach the site.
- **Watch storage:** Neon's free plan allows 1 gigabyte. The database held 621 megabytes when it was loaded on December 15, 2026; check it with `select pg_size_pretty(pg_database_size(current_database()))`.
