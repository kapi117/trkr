import { checkBearer } from "@/lib/auth";
import { mcpHandler } from "@/lib/mcp";

async function handler(req: Request) {
  if (!checkBearer(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return mcpHandler(req);
}

export { handler as GET, handler as POST, handler as DELETE };
export const maxDuration = 60;
