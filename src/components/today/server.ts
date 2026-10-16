import { connection } from "next/server";
import { runTool } from "@/lib/tools/run";

/**
 * First-render data for server components. Awaits the request (so the work is
 * dynamic under Cache Components) and returns plain JSON, the same shape the
 * client gets from callTool (Dates become ISO strings).
 */
export async function serverTool<T = unknown>(name: string, input: unknown = {}): Promise<T> {
  await connection();
  const out = await runTool(name, input, { channel: "app" });
  return JSON.parse(JSON.stringify(out ?? null)) as T;
}
