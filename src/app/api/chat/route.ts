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

export const maxDuration = 60;

const MODEL = "gemini-3.5-flash";
const MAX_HISTORY = 16; // UI messages sent to the model; older ones are dropped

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

export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return Response.json({ error: "Unauthorized" }, { status: 401 });

  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return Response.json(
      { error: "The assistant is not configured yet. Add GOOGLE_GENERATIVE_AI_API_KEY to enable it." },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => null)) as { messages?: UIMessage[] } | null;
  const raw = Array.isArray(body?.messages) ? body.messages : [];
  if (!raw.length) return Response.json({ error: "No messages" }, { status: 400 });
  // Only the newest user turn may carry image data; older turns keep a text placeholder
  const messages = imagesForLastTurnOnly(raw);
  const input = lastUserInput(messages);

  const result = streamText({
    model: google(MODEL),
    instructions: await buildInstructions(),
    messages: await convertToModelMessages(messages.slice(-MAX_HISTORY)),
    tools: buildChatTools(),
    stopWhen: isStepCount(8),
    abortSignal: req.signal,
    providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" } } },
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
