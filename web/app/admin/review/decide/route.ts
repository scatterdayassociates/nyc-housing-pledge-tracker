// Saves one review decision from the plain form on /admin/review, then sends the reviewer back.
// Works without JavaScript. Checks the password again rather than trusting the proxy alone, and
// refuses a post from another site.
import type { NextRequest } from "next/server";
import { AUTH_CHALLENGE, reviewerFrom } from "@/lib/auth";
import { parseDecision } from "@/lib/review";
import { linkAnchor, reviewDb, saveDecision } from "@/lib/review-db";

function back(query: string, anchor = ""): Response {
  return new Response(null, { status: 303, headers: { Location: `/admin/review?${query}${anchor ? `#${anchor}` : ""}`, "Cache-Control": "no-store" } });
}

function fromThisSite(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const reviewer = reviewerFrom(request.headers.get("authorization"));
  if (!reviewer) {
    return new Response("Sign in to review links.", { status: 401, headers: { "WWW-Authenticate": AUTH_CHALLENGE } });
  }
  if (!fromThisSite(request)) return new Response("Decisions can only be saved from the review page.", { status: 403 });

  const decision = parseDecision(await request.formData());
  if ("error" in decision) return back(`message=${decision.error}`);
  const sql = reviewDb();
  if (!sql) return back("message=connection");
  const saved = await saveDecision(sql, decision, reviewer);
  return saved ? back("message=saved", linkAnchor(decision)) : back("message=gone");
}
