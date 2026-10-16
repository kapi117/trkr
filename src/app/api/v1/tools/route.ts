import { z } from "zod";
import { isAuthorized } from "@/lib/auth";
import { tools } from "@/lib/tools";

/** List every tool with its JSON Schema. */
export async function GET(req: Request) {
  if (!(await isAuthorized(req))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json({
    data: tools.map((t) => ({
      name: t.name,
      description: t.description,
      readOnly: !!t.readOnly,
      input: z.toJSONSchema(t.input, { io: "input" }),
    })),
  });
}
