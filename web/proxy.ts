// Asks for a user name and password before any /admin page. The password is ADMIN_PASSWORD; the
// user name is saved as the reviewer. With no password set, /admin stays closed. The save route
// checks again on its own, so this is not the only gate.
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_CHALLENGE, reviewerFrom } from "@/lib/auth";

export function proxy(request: NextRequest) {
  if (!reviewerFrom(request.headers.get("authorization"))) {
    return new NextResponse("Sign in to review links.", {
      status: 401,
      headers: { "WWW-Authenticate": AUTH_CHALLENGE, "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
    });
  }
  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex");
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  matcher: ["/admin/:path*"],
};
