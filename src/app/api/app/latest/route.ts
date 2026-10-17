import { checkBearer } from "@/lib/auth";
import { APP_VERSION } from "@/lib/app-version";

// Latest Android app build, for the in-app updater. Rewritten by android/scripts/release.sh.
export function GET(req: Request) {
  if (!checkBearer(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json({ ...APP_VERSION, url: "/trkr.apk" }, { headers: { "cache-control": "no-store" } });
}
