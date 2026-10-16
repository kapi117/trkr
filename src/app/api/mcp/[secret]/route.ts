import { safeEqual } from "@/lib/auth";
import { mcpHandler } from "@/lib/mcp";

// Secret-path endpoint for clients that can't send headers (claude.ai custom connectors).
async function handler(req: Request, ctx: RouteContext<"/api/mcp/[secret]">) {
  const { secret } = await ctx.params;
  const expected = process.env.TRKR_MCP_PATH_SECRET;
  if (!expected || !safeEqual(secret, expected)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return mcpHandler(req);
}

export { handler as GET, handler as POST, handler as DELETE };
export const maxDuration = 60;
