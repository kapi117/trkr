import { z } from "zod";
import { tools } from "@/lib/tools";

// Public: the schema itself contains no data.
export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const paths = Object.fromEntries(
    tools.map((t) => [
      `/api/v1/tools/${t.name}`,
      {
        post: {
          operationId: t.name,
          summary: t.description,
          tags: [t.readOnly ? "read" : "write"],
          requestBody: {
            required: true,
            content: { "application/json": { schema: z.toJSONSchema(t.input, { io: "input", target: "openapi-3.0" }) } },
          },
          responses: {
            "200": { description: "OK. Result in `data`." },
            "401": { description: "Missing or wrong bearer token" },
            "422": { description: "Invalid input" },
          },
        },
      },
    ]),
  );
  return Response.json({
    openapi: "3.0.3",
    info: {
      title: "trkr API",
      version: "1",
      description:
        "Personal health source of truth. Every capability is a tool: POST JSON to /api/v1/tools/{name}. The same tools are exposed over MCP at /api/mcp.",
    },
    servers: [{ url: origin }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
    security: [{ bearer: [] }],
    paths,
  });
}
