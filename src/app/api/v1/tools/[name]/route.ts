import { isAuthorized } from "@/lib/auth";
import { runTool, errorMessage } from "@/lib/tools/run";
import { ToolError } from "@/lib/tools/registry";

export async function POST(req: Request, ctx: RouteContext<"/api/v1/tools/[name]">) {
  if (!(await isAuthorized(req))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { name } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const channel = req.headers.get("authorization") ? "api" : "app";
  try {
    return Response.json({ data: await runTool(name, body, { channel }) });
  } catch (e) {
    const status = e instanceof ToolError ? e.status : 500;
    if (status === 500) console.error(`[tool:${name}]`, e);
    return Response.json({ error: errorMessage(e) }, { status });
  }
}
