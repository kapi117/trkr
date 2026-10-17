import { checkBearer } from "@/lib/auth";
import { getAppSettings } from "@/lib/tools/app-settings";

// Remote settings the Android app applies on every sync.
export async function GET(req: Request) {
  if (!checkBearer(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await getAppSettings(), { headers: { "cache-control": "no-store" } });
}
