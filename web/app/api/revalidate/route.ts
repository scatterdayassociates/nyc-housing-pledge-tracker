// Called by the nightly pipeline after it refreshes the marts: expires every cached query so the
// next visit reads the new figures. `expire: 0` makes that visit wait for fresh numbers instead of
// being shown the previous night's, so a page never mixes two nights' figures (DECISIONS.md).
import { revalidateTag } from "next/cache";
import { checkSecret } from "@/lib/auth";
import { DATA_TAG } from "@/lib/db";

export async function POST(request: Request) {
  const check = checkSecret(request.headers.get("x-revalidate-secret"));
  if (check === "unset") return Response.json({ error: "Refreshing is turned off: no secret is configured." }, { status: 503 });
  if (check === "wrong") return Response.json({ error: "The secret does not match." }, { status: 401 });
  revalidateTag(DATA_TAG, { expire: 0 });
  return Response.json({ revalidated: true, at: new Date().toISOString() });
}
