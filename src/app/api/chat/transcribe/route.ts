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
              text: "Transcribe the speech in this recording verbatim, in the language spoken. Return only the words actually spoken, no quotes or commentary. Never add, guess or complete anything. If there is no clearly intelligible human speech (silence, noise, music, mumbling), reply with exactly: NO_SPEECH",
            },
            { type: "file", data: bytes, mediaType },
          ],
        },
      ],
    });
    const transcript = text.trim();
    if (!transcript || /^no_speech\.?$/i.test(transcript)) return Response.json({ text: "" });
    // Speech runs at about 2 to 3 words a second: far more words than the recording could hold
    // means the model invented them, so don't let the client auto-send it
    const seconds = Number(req.headers.get("x-audio-seconds"));
    const words = transcript.split(/\s+/).length;
    const suspicious = Number.isFinite(seconds) && seconds > 0 && words > seconds * 4 + 4;
    if (suspicious) console.warn(`[transcribe] ${words} words from ${seconds}s of audio`);
    return Response.json({ text: transcript, suspicious });
  } catch (e) {
    console.error("[transcribe]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Could not transcribe that. Try again or type it." }, { status: 502 });
  }
}
