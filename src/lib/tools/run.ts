import { z } from "zod";
import { toolsByName } from ".";
import { ToolError, type ToolContext } from "./registry";

/** Validate input and run a tool by name. Throws ToolError on bad input. */
export async function runTool(name: string, input: unknown, ctx: ToolContext) {
  const tool = toolsByName.get(name);
  if (!tool) throw new ToolError(`Unknown tool: ${name}`, 404);
  const parsed = tool.input.safeParse(input ?? {});
  if (!parsed.success) throw new ToolError(z.prettifyError(parsed.error), 422);
  return tool.run(parsed.data, ctx);
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
