import { generateText, isStepCount } from "ai";
import { google } from "@ai-sdk/google";
import { db, schema } from "@/db";
import { isAuthorized } from "@/lib/auth";
import { buildChatTools } from "@/lib/assistant/tools";
import { buildInstructions } from "@/lib/assistant/context";

// One-shot assistant turn for the Android home-screen widget: spoken text in, a short
// reply out (shown as a notification). Same tools and context as the in-app chat.

const MODEL = "gemini-3.5-flash";

export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as {
    text?: string;
    location?: { lat?: number; lng?: number; accuracyM?: number };
  } | null;
  const loc = body?.location;
  const location =
    loc && typeof loc.lat === "number" && typeof loc.lng === "number" ? { lat: loc.lat, lng: loc.lng, accuracyM: loc.accuracyM } : undefined;
  const text = body?.text?.trim();
  if (!text) return Response.json({ error: "No text" }, { status: 400 });

  try {
    const result = await generateText({
      model: google(MODEL),
      instructions: `${await buildInstructions()}\n\nThis message was spoken into the home-screen widget. Act on it, then reply in one short plain-text sentence (no markdown) that fits a phone notification.${location ? " The user's phone shared its location: use where_am_i and 'here' in route_estimate." : ""}`,
      prompt: text,
      tools: buildChatTools({ location }),
      stopWhen: isStepCount(8),
      abortSignal: AbortSignal.timeout(50_000),
      providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" } } },
    });
    const toolCalls = result.steps.flatMap((s) => s.toolCalls.map((c) => ({ name: c.toolName, input: c.input })));
    await db.insert(schema.ingestLog).values({ input: text, channel: "widget", result: { toolCalls, text: result.text, model: MODEL } });
    return Response.json({ reply: result.text.trim() || "Done.", tools: toolCalls.map((c) => c.name) });
  } catch (e) {
    console.error("[assistant/quick]", e);
    return Response.json({ reply: "Could not reach the assistant. Nothing was saved.", error: true }, { status: 502 });
  }
}

export const maxDuration = 60;
