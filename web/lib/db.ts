// Read-only database access for the web app. Pages read mart views and core.counting_rules only.
import postgres from "postgres";

// Every query result is cached under this tag; /api/revalidate expires it after each pipeline run.
export const DATA_TAG = "pipeline-data";

let client: postgres.Sql | undefined;

export function db(): postgres.Sql {
  if (!client) {
    const url = process.env.DATABASE_URL_READONLY;
    if (!url) {
      throw new Error("DATABASE_URL_READONLY is not set. Copy .env.example to .env in the repository root.");
    }
    // prepare: false because Neon's pooled connection string runs through a transaction pooler.
    // Column names arrive in camelCase (data_through -> dataThrough).
    client = postgres(url, { max: 5, prepare: false, transform: postgres.camel });
  }
  return client;
}
