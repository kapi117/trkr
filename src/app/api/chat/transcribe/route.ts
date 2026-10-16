import { generateText } from "ai";
import { google } from "@ai-sdk/google";
import { isAuthorized } from "@/lib/auth";

export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024;

/** POST raw audio (webm, mp4, ogg, wav, m4a) as the body or as multipart field "audio". Returns { text }. */
export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return Response.json({ error: "The assistant is not configured yet." }, { status: 503 });
  }

  let bytes: Uint8Array;
  let mediaType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  try {
    if (mediaType.startsWith("multipart/form-data")) {
      const file = (await req.formData()).get("audio");
      if (!(file instanceof Blob)) return Response.json({ error: "Missing audio" }, { status: 400 });
      mediaType = file.type.split(";")[0];
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      bytes = new Uint8Array(await req.arrayBuffer());
    }
  } catch {
    return Response.json({ error: "Could not read audio" }, { status: 400 });
  }
  if (!bytes.length) return Response.json({ error: "Empty recording" }, { status: 400 });
  if (bytes.length > MAX_BYTES) return Response.json({ error: "Recording is too long" }, { status: 413 });
  if (!mediaType.startsWith("audio/") && !mediaType.startsWith("video/")) mediaType = "audio/webm";
  // Gemini wants audio/*; iOS and Chrome sometimes label audio-only containers as video/*
  if (mediaType === "video/mp4") mediaType = "audio/mp4";
  if (mediaType === "video/webm") mediaType = "audio/webm";

  try {
    const { text } = await generateText({
      model: google("gemini-3.5-flash"),
      providerOptions: { google: { thinkingConfig: { thinkingLevel: "minimal" } } },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Transcribe this voice note exactly as spoken. It is someone logging health and fitness data (workouts, meals, sleep). Return only the transcript text, no quotes or commentary. If there is no speech, return an empty string.",
            },
            { type: "file", data: bytes, mediaType },
          ],
        },
      ],
    });
    return Response.json({ text: text.trim() });
  } catch (e) {
    console.error("[transcribe]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Could not transcribe that. Try again or type it." }, { status: 502 });
  }
}
