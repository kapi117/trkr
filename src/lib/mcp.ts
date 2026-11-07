import { createMcpHandler } from "mcp-handler";
import { tools } from "@/lib/tools";
import { errorMessage } from "@/lib/tools/run";
import { COACHING, INSTRUCTIONS } from "@/lib/agent-instructions";

export const mcpHandler = createMcpHandler(
  (server) => {
    for (const tool of tools.filter((t) => !t.internal)) {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.input,
          annotations: { readOnlyHint: !!tool.readOnly },
        },
        async (input: unknown) => {
          try {
            const result = await tool.run(input as never, { channel: "mcp" });
            return { content: [{ type: "text" as const, text: JSON.stringify(result ?? null) }] };
          } catch (e) {
            return { isError: true, content: [{ type: "text" as const, text: errorMessage(e) }] };
          }
        },
      );
    }
  },
  { serverInfo: { name: "trkr", version: "1.0.0" }, instructions: `${INSTRUCTIONS}\n${COACHING}` },
);
