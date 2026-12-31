import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Lightweight cookie-existence check for protected API routes.
 * Full session validation always runs inside each Route Handler.
 * Guest mode remains accessible on `/` and `/tasks` without a session cookie.
 */
export function proxy(request: NextRequest) {
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/notes/:path*",
    "/api/tasks/:path*",
    "/api/daily-entries/:path*",
    "/api/sync/stream/:path*",
    "/api/notifications/subscribe",
    "/api/notifications/test",
    "/api/uploads/:path*",
    "/api/user/:path*",
  ],
};
