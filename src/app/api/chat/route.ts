import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { google } from "@ai-sdk/google";
import { db, schema } from "@/db";
import { isAuthorized } from "@/lib/auth";
import { buildChatTools } from "@/lib/assistant/tools";
import { buildInstructions } from "@/lib/assistant/context";
import { countImages, imagesForLastTurnOnly } from "@/lib/assistant/images";

export const maxDuration = 120;

// Override without a deploy via env. 3.8 Flash at medium thinking gave the most specific coaching in a side-by-side (Nov 2026)
const MODEL = process.env.CHAT_MODEL || "gemini-3.8-flash";
const THINKING = (process.env.CHAT_THINKING || "medium") as "minimal" | "low" | "medium" | "high";
const MAX_HISTORY = 16; // UI messages sent to the model; older ones are dropped

/** Last MAX_HISTORY messages, starting on a user turn: Gemini rejects history that opens with a tool call. */
function recent(messages: UIMessage[]) {
  const tail = messages.slice(-MAX_HISTORY);
  const first = tail.findIndex((m) => m.role === "user");
  return first > 0 ? tail.slice(first) : tail;
}

/** Text of the newest user message plus an image count. Image data is never logged. */
function lastUserInput(messages: UIMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "user") continue;
    const text = messages[i].parts
      .map((p) => (p.type === "text" ? p.text : ""))
      .join("")
      .trim();
    const n = countImages(messages[i]);
    return n ? `${text} [${n} image${n === 1 ? "" : "s"}]`.trim() : text;
  }
  return "";
}

function friendlyError(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (/429|quota|rate/i.test(msg)) return "The assistant is rate limited right now. Try again in a minute.";
  if (/503|overloaded|unavailable/i.test(msg)) return "The model is busy. Try again in a moment.";
  if (/api key|permission|403|401/i.test(msg)) return "The assistant could not authenticate with the model provider.";
  console.error("[chat]", msg);
  return "Something went wrong. Nothing was lost; try again.";
}

function parseLocation(v: { lat?: unknown; lng?: unknown; accuracyM?: unknown } | undefined) {
  if (!v || typeof v.lat !== "number" || typeof v.lng !== "number") return undefined;
  if (Math.abs(v.lat) > 90 || Math.abs(v.lng) > 180) return undefined;
  return { lat: v.lat, lng: v.lng, accuracyM: typeof v.accuracyM === "number" ? Math.round(v.accuracyM) : undefined };
}

function locationLine(loc: ReturnType<typeof parseLocation>) {
  return loc
    ? `\n\nThe user's phone shared its location with this message (about ${loc.accuracyM ?? "?"} m accuracy). Use where_am_i to see if they are at Home or the Office, and 'here' in route_estimate.`
    : "";
}

export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return Response.json({ error: "Unauthorized" }, { status: 401 });

  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return Response.json(
      { error: "The assistant is not configured yet. Add GOOGLE_GENERATIVE_AI_API_KEY to enable it." },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    messages?: UIMessage[];
    location?: { lat?: unknown; lng?: unknown; accuracyM?: unknown };
  } | null;
  const location = parseLocation(body?.location);
  const raw = Array.isArray(body?.messages) ? body.messages : [];
  if (!raw.length) return Response.json({ error: "No messages" }, { status: 400 });
  // Only the newest user turn may carry image data; older turns keep a text placeholder
  const messages = imagesForLastTurnOnly(raw);
  const input = lastUserInput(messages);

  const result = streamText({
    model: google(MODEL),
    instructions: `${await buildInstructions()}${locationLine(location)}`,
    messages: await convertToModelMessages(recent(messages), { ignoreIncompleteToolCalls: true }),
    tools: buildChatTools({ location }),
    stopWhen: isStepCount(8),
    abortSignal: req.signal,
    providerOptions: { google: { thinkingConfig: { thinkingLevel: THINKING } } },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      onError: friendlyError,
      onEnd: async ({ responseMessage, isAborted }) => {
        try {
          const parts = responseMessage.parts as Array<Record<string, unknown>>;
          const toolCalls = parts
            .filter((p) => typeof p.type === "string" && (p.type as string).startsWith("tool-"))
            .map((p) => {
              const out = p.output as Record<string, unknown> | undefined;
              return {
                name: (p.type as string).slice(5),
                state: p.state,
                input: p.input,
                error: typeof out?.error === "string" ? out.error : p.errorText,
              };
            });
          const text = parts.map((p) => (p.type === "text" ? String(p.text) : "")).join("").trim();
          if (!input && !toolCalls.length) return;
          await db.insert(schema.ingestLog).values({
            input,
            channel: "app_chat",
            result: { toolCalls, text, aborted: isAborted || undefined, model: MODEL },
          });
        } catch (e) {
          console.error("[chat] ingest_log", e);
        }
      },
    }),
    consumeSseStream: consumeStream,
  });
}
