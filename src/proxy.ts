import { NextResponse, type NextRequest } from "next/server";
import { checkBearer, SESSION_COOKIE, verifySessionValue } from "@/lib/auth";

// Optimistic gate for the web UI. API routes check auth themselves
// (bearer or cookie), so they are excluded here.
export async function proxy(req: NextRequest) {
  const ok = await verifySessionValue(req.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();
  // The Android app's updater downloads the APK with its API token instead of a cookie
  if (req.nextUrl.pathname === "/trkr.apk" && checkBearer(req)) return NextResponse.next();
  const url = new URL("/login", req.url);
  url.searchParams.set("next", req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|login|_next|favicon.ico|icon|apple-icon|manifest.webmanifest|sw.js|.*\\.(?:png|svg|jpg|webp|ico|txt)$).*)"],
};
