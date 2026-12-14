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
