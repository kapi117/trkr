import { checkBearer } from "@/lib/auth";
import { runTool, errorMessage } from "@/lib/tools/run";
import { ToolError } from "@/lib/tools/registry";

// Phone-detected movement segments from the trkr Android app. Contract: docs/ANDROID.md.
export async function POST(req: Request) {
  if (!checkBearer(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });
  try {
    return Response.json({ data: await runTool("movement_ingest", body, { channel: "api" }) });
  } catch (e) {
    const status = e instanceof ToolError ? e.status : 500;
    if (status === 500) console.error("[ingest:movement]", e);
    return Response.json({ error: errorMessage(e) }, { status });
  }
}

export const maxDuration = 60;
