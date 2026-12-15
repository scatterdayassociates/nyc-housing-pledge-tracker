// Password checks for the link review page and the refresh route. Both compare in constant time:
// each side is hashed first, so the comparison takes the same time whatever the lengths.
import { createHash, timingSafeEqual } from "node:crypto";

/** Sent with a 401 so the browser asks for a user name and password. */
export const AUTH_CHALLENGE = 'Basic realm="Link review", charset="UTF-8"';

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function sameSecret(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected));
}

/** The user name and password from a basic authentication header, or null if it is not one. */
export function parseBasicAuth(header: string | null | undefined): { user: string; password: string } | null {
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})\s*$/i.exec(header ?? "");
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) return null;
  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

/**
 * The reviewer's name when the header carries the admin password, otherwise null. The user name
 * is saved with each decision, so it must be present and short. With no password set the page
 * stays closed to everyone.
 */
export function reviewerFrom(header: string | null | undefined, password = process.env.ADMIN_PASSWORD): string | null {
  if (!password) return null;
  const credentials = parseBasicAuth(header);
  if (!credentials) return null;
  const passwordMatches = sameSecret(credentials.password, password);
  const user = credentials.user.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!passwordMatches || user.length === 0 || user.length > 80) return null;
  return user;
}

/** Whether a refresh request carries the shared secret: "unset" when none is configured. */
export function checkSecret(given: string | null | undefined, secret = process.env.REVALIDATE_SECRET): "unset" | "wrong" | "ok" {
  if (!secret) return "unset";
  if (!given) return "wrong";
  return sameSecret(given, secret) ? "ok" : "wrong";
}
