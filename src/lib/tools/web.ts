import { z } from "zod";
import { generateText } from "ai";
import { google } from "@ai-sdk/google";
import { defineTool, ToolError } from "./registry";

// Web access for the assistant: a grounded Google search (run as its own model call,
// since search grounding can't share a request with function tools) and page reading.

export const webSearch = defineTool({
  name: "web_search",
  description:
    "Search the web and get a short, sourced answer. Use for facts outside the user's data: product labels and ingredients, opening hours, research findings, prices, news. Phrase the query precisely.",
  readOnly: true,
  input: z.object({ query: z.string().min(3) }),
  async run({ query }) {
    if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) throw new ToolError("Web search isn't configured", 503);
    const result = await generateText({
      model: google("gemini-3.5-flash"),
      tools: { google_search: google.tools.googleSearch({}) },
      prompt: `Search the web and answer concisely with concrete facts and numbers. Say plainly if you can't find a reliable answer.\n\nQuestion: ${query}`,
      abortSignal: AbortSignal.timeout(25_000),
    });
    const sources = result.sources
      .filter((s) => s.sourceType === "url")
      .map((s) => ({ title: s.title ?? null, url: (s as { url: string }).url }))
      .slice(0, 8);
    return { answer: result.text.trim(), sources };
  },
});

export const readWebPage = defineTool({
  name: "read_web_page",
  description: "Fetch a web page and return its readable text (first ~8000 characters). Use after web_search when the details matter.",
  readOnly: true,
  input: z.object({ url: z.string().url() }),
  async run({ url }) {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) throw new ToolError("Only http(s) pages", 422);
    const res = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (trkr)" }, signal: AbortSignal.timeout(10_000), redirect: "follow" });
    if (!res.ok) throw new ToolError(`Page returned ${res.status}`, 502);
    const html = await res.text();
    const text = html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n")
      .trim();
    const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? null;
    return { url: res.url, title, text: text.slice(0, 8000), truncated: text.length > 8000 };
  },
});

export default [webSearch, readWebPage];
