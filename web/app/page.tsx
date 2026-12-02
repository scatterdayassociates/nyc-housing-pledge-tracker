import { cacheLife, cacheTag } from "next/cache";
import { DATA_TAG, db } from "@/lib/db";

// Milestone 0 placeholder: proves the page can read the database through lib/db.ts.
async function getDatabaseTime(): Promise<string> {
  "use cache";
  cacheTag(DATA_TAG);
  cacheLife("max");
  const [row] = await db()<{ now: Date }[]>`select now()`;
  return row.now.toISOString();
}

export default async function Home() {
  const databaseTime = await getDatabaseTime();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Housing Pledge Tracker</h1>
      <p className="text-lg text-zinc-700 dark:text-zinc-300">
        Tracking New York City&apos;s pledge to start 200,000 new income-restricted affordable homes
        from Fiscal Year 2027 through Fiscal Year 2036.
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Database connected. Database clock at the last page refresh:{" "}
        <time dateTime={databaseTime}>{databaseTime}</time>
      </p>
    </main>
  );
}
