import { tool, type ToolSet } from "ai";
import type { z } from "zod";
import { tools } from "@/lib/tools";
import { errorMessage } from "@/lib/tools/run";
import type { ToolContext } from "@/lib/tools/registry";

const MAX_RESULT_CHARS = 30_000;

/** Every non-internal registry tool as an AI SDK tool. Errors become readable results, never throws. */
export function buildChatTools(ctx: Omit<ToolContext, "channel"> = {}): ToolSet {
  const set: ToolSet = {};
  for (const t of tools) {
    if (t.internal) continue;
    set[t.name] = tool({
      description: t.description,
      inputSchema: t.input as z.ZodType<Record<string, unknown>>,
      execute: async (input: Record<string, unknown>) => {
        try {
          const out = await t.run(input, { ...ctx, channel: "app_chat" });
          // Keep the context window safe if a read tool returns a lot
          const json = JSON.stringify(out) ?? "null";
          if (json.length > MAX_RESULT_CHARS) {
            return { truncated: true, note: "Result too large, narrow the query.", preview: json.slice(0, 4000) };
          }
          return out ?? { ok: true };
        } catch (e) {
          return { error: errorMessage(e) };
        }
      },
    });
  }
  return set;
}
