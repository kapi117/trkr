import { z } from "zod";

// One definition per capability. The same tool powers:
//   - REST:  POST /api/v1/tools/{name}   (OpenAPI at /api/v1/openapi.json)
//   - MCP:   /api/mcp                    (Claude, other agents)
//   - Chat:  in-app assistant via AI SDK tools
// Add a tool here and every surface gets it.

export type ToolContext = {
  channel: "api" | "mcp" | "app_chat" | "app";
  /** The phone's current position, when the client shared it (in-app chat, widget) */
  location?: { lat: number; lng: number; accuracyM?: number };
};

export type Tool<I extends z.ZodType = z.ZodType, O = unknown> = {
  name: string;
  description: string;
  input: I;
  /** Read-only tools never write; agents may call them freely. */
  readOnly?: boolean;
  /** Internal tools (e.g. sync plumbing) are REST-only: hidden from MCP and chat. */
  internal?: boolean;
  run: (input: z.infer<I>, ctx: ToolContext) => Promise<O>;
};

export function defineTool<I extends z.ZodType, O>(tool: Tool<I, O>): Tool<I, O> {
  return tool;
}

export class ToolError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

// ---------- Shared input helpers ----------

/** ISO datetime or date; defaults applied by callers. */
export const isoDateTime = z
  .string()
  .describe("ISO 8601 datetime, e.g. 2026-10-16T07:30:00+02:00. Omit for now.");

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Calendar date YYYY-MM-DD");

export const uuid = z.string().uuid();

export const sourceInput = z
  .enum(["manual", "agent", "garmin", "import", "health_connect", "phone"])
  .optional()
  .describe("Where the data came from. Agents should send 'agent'.");
