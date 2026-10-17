"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type FileUIPart, type UIMessage } from "ai";
import { ImagePlus, Image as ImageIcon, Loader2, Mic, RotateCcw, SendHorizontal, Square, X } from "lucide-react";
import { Button, Card, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { IMAGE_PLACEHOLDER, MAX_IMAGES, imagesForLastTurnOnly, stripImages } from "@/lib/assistant/images";
import { receiptFor, type Receipt } from "@/lib/assistant/receipts";
import { prepareImage } from "./image-input";
import { ReceiptRow, type UndoStatus } from "./receipt";
import { useRecorder, type AudioMeta } from "./use-recorder";

/**
 * In-app assistant: type or talk, it logs or answers through the tool registry.
 *
 * Voice: tap the mic to record (MediaRecorder; webm on Chrome, mp4 on iOS Safari), tap again
 * to stop. The audio goes to /api/chat/transcribe, the text lands in the input, and it is sent
 * automatically after 1.5s unless you tap Edit or type. Nothing is sent before then.
 *
 * Images: the attach button takes up to 4 photos or screenshots (camera or gallery). They are
 * downscaled and re-encoded in the browser, sent as file parts, and only the newest user turn
 * carries image data. Persisted threads keep an "[image]" placeholder instead of the pixels.
 *
 * Other screens can refresh after a write by listening for the `trkr:data-changed` window event.
 */
export const DATA_CHANGED_EVENT = "trkr:data-changed";

const STORAGE_KEY = "trkr-assistant-v1";
const AUTO_SEND_MS = 1500;

type PendingImage = { id: string; url: string };

// Only the newest user turn goes out with image data (keeps the request body small)
// Latest known position, refreshed before each send when location is already allowed (never prompts)
let lastLocation: { lat: number; lng: number; accuracyM: number } | undefined;
async function refreshLocation() {
  try {
    if (!("geolocation" in navigator) || !navigator.permissions) return;
    const state = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    if (state.state !== "granted") return;
    await new Promise<void>((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (p) => {
          lastLocation = { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) };
          resolve();
        },
        () => resolve(),
        { enableHighAccuracy: false, maximumAge: 120_000, timeout: 2500 },
      ),
    );
  } catch {
    /* location is optional */
  }
}

const transport = new DefaultChatTransport({
  api: "/api/chat",
  prepareSendMessagesRequest: ({ messages }) => ({
    body: { messages: imagesForLastTurnOnly(messages), location: lastLocation },
  }),
});

type Stored = { messages: UIMessage[]; undone: Record<string, boolean> };

function readStore(): Stored | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function writeStore(value: Stored | null) {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode or blocked storage: the thread simply is not remembered.
  }
}

function errorText(error: Error | undefined) {
  if (!error) return null;
  try {
    const j = JSON.parse(error.message) as { error?: string };
    if (j.error) return j.error;
  } catch {
    // not JSON
  }
  return error.message || "Something went wrong. Try again.";
}

function mmss(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type Item =
  | { kind: "receipt"; key: string; receipt: Receipt }
  | { kind: "failure"; key: string; text: string }
  | { kind: "text"; key: string; text: string };

function itemsFor(message: UIMessage): Item[] {
  const out: Item[] = [];
  message.parts.forEach((part, idx) => {
    if (part.type === "text") {
      if (part.text.trim()) out.push({ kind: "text", key: `${message.id}-${idx}`, text: part.text });
      return;
    }
    if (!isToolUIPart(part)) return;
    const name = getToolName(part);
    if (part.state === "output-error") {
      out.push({ kind: "failure", key: part.toolCallId, text: "That did not go through. Nothing was saved." });
      return;
    }
    if (part.state !== "output-available") return;
    const output = part.output as Record<string, unknown> | undefined;
    if (output && typeof output.error === "string") {
      if (!name.startsWith("list_") && !name.startsWith("get_") && name !== "query_sql") {
        out.push({ kind: "failure", key: part.toolCallId, text: `Could not save: ${output.error}` });
      }
      return;
    }
    const receipt = receiptFor(name, part.input, output);
    if (receipt) out.push({ kind: "receipt", key: part.toolCallId, receipt });
  });
  return out;
}

/** Sent message: image thumbnails (or an "Image" chip for restored placeholders) above the text. */
function UserBubble({ message }: { message: UIMessage }) {
  const thumbs = message.parts.filter((p): p is FileUIPart => p.type === "file" && p.mediaType.startsWith("image/"));
  const texts = message.parts.map((p) => (p.type === "text" ? p.text : ""));
  const placeholders = texts.filter((t) => t === IMAGE_PLACEHOLDER).length;
  const text = texts.filter((t) => t !== IMAGE_PLACEHOLDER).join("").trim();
  return (
    <div className="ml-auto flex max-w-[85%] flex-col items-end gap-2">
      {thumbs.length > 0 || placeholders > 0 ? (
        <div className="flex flex-wrap justify-end gap-2">
          {thumbs.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={p.url} alt={`Sent image ${i + 1}`} className="size-16 rounded-sm border-2 border-line object-cover" />
          ))}
          {Array.from({ length: placeholders }, (_, i) => (
            <span
              key={`ph-${i}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-pill border-2 border-line bg-surface px-3 text-sm font-bold"
            >
              <ImageIcon className="size-4" aria-hidden />
              Image
            </span>
          ))}
        </div>
      ) : null}
      {text ? <p className="rounded-md bg-sunken px-4 py-2 text-base">{text}</p> : null}
    </div>
  );
}

export function Assistant({ compact = false, className }: { compact?: boolean; className?: string }) {
  const router = useRouter();
  const { messages, setMessages, sendMessage, regenerate, status, error, clearError } = useChat({ transport });
  const [input, setInput] = useState("");
  const [images, setImages] = useState<PendingImage[]>([]);
  const [preparing, setPreparing] = useState(0);
  const [imageError, setImageError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false); // voice text waiting out the undo window
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [undo, setUndo] = useState<Record<string, UndoStatus>>({});
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const loaded = useRef(false);
  const prevStatus = useRef(status);

  const busy = status === "submitted" || status === "streaming";

  // Restore the thread for this tab session
  useEffect(() => {
    const s = readStore();
    if (s?.messages?.length) {
      setMessages(s.messages);
      // Restoring from sessionStorage can only happen after hydration
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUndo(Object.fromEntries(Object.keys(s.undone ?? {}).map((k) => [k, "done" as const])));
    }
    loaded.current = true;
  }, [setMessages]);

  // Persist when a turn settles; tell other screens when something may have been written
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (!loaded.current || busy) return;
    const undone = Object.fromEntries(Object.entries(undo).filter(([, v]) => v === "done").map(([k]) => [k, true]));
    writeStore(messages.length ? { messages: stripImages(messages.slice(-12)), undone } : null);
    if (was !== "ready" && was !== "error" && status === "ready") {
      const last = messages[messages.length - 1];
      // Any tool call may have changed data (day plan, reminders, trackers...), not only logs
      if (last?.role === "assistant" && last.parts.some((p) => p.type.startsWith("tool-") || p.type === "dynamic-tool")) {
        window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
        router.refresh();
      }
    }
  }, [status, busy, messages, undo, router]);

  useEffect(() => {
    void refreshLocation();
    const onVisible = () => document.visibilityState === "visible" && void refreshLocation();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if ((!text && !images.length) || busy || preparing) return;
      setVoiceError(null);
      setImageError(null);
      clearError();
      setPending(false);
      setInput("");
      const files: FileUIPart[] = images.map((im, i) => ({
        type: "file",
        mediaType: "image/jpeg",
        filename: `image-${i + 1}.jpg`,
        url: im.url,
      }));
      setImages([]);
      void sendMessage(files.length ? (text ? { text, files } : { files }) : { text });
      void refreshLocation(); // keep it fresh for the next message
    },
    [busy, preparing, images, sendMessage, clearError],
  );

  const onPickImages = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(e.target.files ?? []);
      e.target.value = "";
      if (!picked.length) return;
      setImageError(null);
      const room = Math.max(0, MAX_IMAGES - images.length);
      const take = picked.slice(0, room);
      if (picked.length > room) setImageError(`Up to ${MAX_IMAGES} images per message.`);
      if (!take.length) return;
      setPreparing(take.length);
      const results = await Promise.allSettled(take.map((f) => prepareImage(f)));
      const ok: PendingImage[] = [];
      let failed: string | null = null;
      for (const r of results) {
        if (r.status === "fulfilled") ok.push({ id: crypto.randomUUID(), url: r.value });
        else failed = r.reason instanceof Error ? r.reason.message : "Could not read that image.";
      }
      setImages((cur) => [...cur, ...ok].slice(0, MAX_IMAGES));
      if (failed) setImageError(failed);
      setPreparing(0);
    },
    [images.length],
  );

  // Voice: transcript waits 1.5s in the input, then sends. Tap Edit or type to stop it.
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => sendRef.current(inputRef.current?.value ?? ""), AUTO_SEND_MS);
    return () => clearTimeout(t);
  }, [pending]);

  const transcribe = useCallback(async (blob: Blob, meta: AudioMeta) => {
    setTranscribing(true);
    setVoiceError(null);
    try {
      const res = await fetch("/api/chat/transcribe", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": blob.type || "audio/webm", "x-audio-seconds": meta.seconds.toFixed(1) },
        body: blob,
      });
      const body = (await res.json().catch(() => null)) as { text?: string; error?: string; suspicious?: boolean } | null;
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) throw new Error(body?.error || "Could not transcribe that. Try again or type it.");
      const text = (body?.text ?? "").trim();
      if (!text) {
        setVoiceError("Did not catch anything. Try again a bit closer to the mic.");
        return;
      }
      setInput(text);
      // Only short, plausible transcripts send themselves; anything long or odd waits for a look
      const words = text.split(/\s+/).length;
      if (!body?.suspicious && words <= 30 && words <= meta.seconds * 3.5 + 4) setPending(true);
      else setVoiceError("Check the transcript, then send.");
    } catch (e) {
      setVoiceError(e instanceof Error ? e.message : "Could not transcribe that. Try again or type it.");
    } finally {
      setTranscribing(false);
    }
  }, [router]);

  const recorder = useRecorder(transcribe, setVoiceError);
  const recording = recorder.state === "recording";

  // ?compose=1 focuses the composer, ?voice=1 also starts recording (the browser may refuse
  // without a tap, in which case it just stays focused). The param is removed afterwards.
  const startRef = useRef(recorder.start);
  useEffect(() => {
    startRef.current = recorder.start;
  });
  const composeHandled = useRef(false);
  useEffect(() => {
    if (composeHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const compose = params.get("compose") === "1";
    const voice = params.get("voice") === "1";
    if (!compose && !voice) return;
    composeHandled.current = true;
    inputRef.current?.focus();
    const canRecord = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
    if (voice && canRecord) void startRef.current();
    params.delete("compose");
    params.delete("voice");
    const rest = params.toString();
    router.replace(`${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`, { scroll: false });
  }, [router]);

  const onUndo = useCallback(async (callId: string, spec: { tool: string; id: string }) => {
    setUndo((u) => ({ ...u, [callId]: "working" }));
    try {
      await callTool(spec.tool, { id: spec.id });
      setUndo((u) => ({ ...u, [callId]: "done" }));
      window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
      router.refresh();
    } catch {
      setUndo((u) => ({ ...u, [callId]: "failed" }));
    }
  }, [router]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  // Latest exchanges only: the last one when compact, the last three otherwise
  const userIdx = messages.reduce<number[]>((a, m, i) => (m.role === "user" ? [...a, i] : a), []);
  const from = userIdx.length ? userIdx[Math.max(0, userIdx.length - (compact ? 1 : 3))] : 0;
  const visible = messages.slice(from);
  const serverError = errorText(error);
  const notConfigured = !!serverError && /not configured/i.test(serverError);

  // With no conversation yet, the composer stands alone instead of sitting in a card
  const bare = visible.length === 0 && !serverError;
  const Shell = bare ? "section" : Card;

  return (
    <Shell className={cn("flex flex-col gap-4", !bare && compact && "p-4", className)} aria-label="Assistant">
      {visible.length > 0 ? (
        <div className="flex flex-col gap-4" aria-live="polite">
          {visible.map((m) =>
            m.role === "user" ? (
              <UserBubble key={m.id} message={m} />
            ) : (
              <div key={m.id} className="flex flex-col items-start gap-2">
                {itemsFor(m).map((item) =>
                  item.kind === "receipt" ? (
                    <ReceiptRow
                      key={item.key}
                      receipt={item.receipt}
                      status={undo[item.key] ?? "idle"}
                      onUndo={() => item.receipt.undo && onUndo(item.key, item.receipt.undo)}
                    />
                  ) : item.kind === "failure" ? (
                    <p key={item.key} className="text-sm text-danger">
                      {item.text}
                    </p>
                  ) : (
                    <p key={item.key} className="max-w-prose whitespace-pre-wrap text-base">
                      {item.text}
                    </p>
                  ),
                )}
              </div>
            ),
          )}
          {busy ? (
            <p className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Working on it
            </p>
          ) : null}
        </div>
      ) : null}

      {serverError ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <p className={notConfigured ? "text-ink-muted" : "text-danger"}>{serverError}</p>
          {!notConfigured ? (
            <button
              type="button"
              onClick={() => {
                clearError();
                void regenerate();
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-pill px-2 font-bold text-ink underline decoration-2 underline-offset-4 hover:bg-sunken"
            >
              <RotateCcw className="size-4" aria-hidden />
              Try again
            </button>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <label htmlFor="assistant-input" className="sr-only">
          Tell trkr what you did, ate, or how you slept
        </label>
        {images.length > 0 || preparing > 0 ? (
          <ul className="flex flex-wrap gap-3 pt-2" aria-label="Attached images">
            {images.map((im, i) => (
              <li key={im.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={im.url}
                  alt={`Attached image ${i + 1}`}
                  className="size-20 rounded-sm border-2 border-line object-cover"
                />
                <button
                  type="button"
                  onClick={() => setImages((cur) => cur.filter((x) => x.id !== im.id))}
                  aria-label={`Remove image ${i + 1}`}
                  className="nb-press absolute -right-3 -top-3 inline-flex size-10 items-center justify-center rounded-pill border-2 border-line bg-surface text-ink shadow-nb-sm hover:bg-sunken"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
            {Array.from({ length: preparing }, (_, i) => (
              <li
                key={`prep-${i}`}
                className="flex size-20 items-center justify-center rounded-sm border-2 border-line bg-sunken"
                aria-label="Preparing image"
              >
                <Loader2 className="size-5 animate-spin" aria-hidden />
              </li>
            ))}
          </ul>
        ) : null}
        <div className="rounded-card border-2 border-line bg-surface shadow-nb transition-shadow duration-150 focus-within:shadow-[0_0_0_3px_var(--canvas),0_0_0_6px_var(--focus)]">
          <textarea
            ref={inputRef}
            id="assistant-input"
            value={input}
            rows={2}
            onChange={(e) => {
              setInput(e.target.value);
              if (pending) setPending(false);
              // Grow with the text, up to about six lines
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 168)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder="What did you do, eat, or how did you sleep?"
            enterKeyHint="send"
            autoComplete="off"
            disabled={recording || transcribing}
            className="block max-h-42 min-h-16 w-full resize-none bg-transparent px-4 pt-3.5 text-base leading-snug text-ink placeholder:text-ink-muted focus-visible:outline-none! disabled:opacity-60"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => void onPickImages(e)}
            aria-hidden
            tabIndex={-1}
          />
          <div className="flex items-center gap-1 px-2 pb-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => fileRef.current?.click()}
              disabled={busy || recording || transcribing || preparing > 0 || images.length >= MAX_IMAGES}
              aria-label="Attach images"
            >
              <ImagePlus className="size-5" aria-hidden />
            </Button>
            {recorder.supported ? (
              <Button
                variant={recording ? "danger" : "ghost"}
                size="icon"
                onClick={() => (recording ? recorder.stop() : void recorder.start())}
                disabled={transcribing || busy}
                aria-label={recording ? "Stop recording" : "Record by voice"}
                aria-pressed={recording}
              >
                {transcribing ? <Loader2 className="size-5 animate-spin" aria-hidden /> : recording ? <Square className="size-5" aria-hidden /> : <Mic className="size-5" aria-hidden />}
              </Button>
            ) : null}
            <Button
              type="submit"
              size="icon"
              className="ml-auto"
              disabled={(!input.trim() && !images.length) || busy || recording || transcribing || preparing > 0}
              aria-label="Send"
            >
              {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <SendHorizontal className="size-5" aria-hidden />}
            </Button>
          </div>
        </div>

        <div className="text-sm empty:hidden" aria-live="polite">
          {recording ? (
            <p className="flex items-center gap-2 font-bold">
              <span className="size-2.5 rounded-full bg-danger-fill ring-2 ring-line" aria-hidden />
              Recording {mmss(recorder.elapsed)}. Tap the square to stop.
            </p>
          ) : transcribing ? (
            <p className="text-ink-muted">Transcribing</p>
          ) : pending ? (
            <p className="flex items-center gap-2 text-ink-muted">
              Sending in a moment
              <button
                type="button"
                onClick={() => {
                  setPending(false);
                  inputRef.current?.focus();
                }}
                className="inline-flex min-h-10 items-center rounded-pill px-3 font-bold text-ink underline decoration-2 underline-offset-4 hover:bg-sunken"
              >
                Edit
              </button>
            </p>
          ) : voiceError || imageError ? (
            <p role="alert" className="text-danger">
              {voiceError ?? imageError}
            </p>
          ) : null}
        </div>
      </form>

      {messages.length > 0 && !busy ? (
        <div className="-mt-2 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setUndo({});
              clearError();
              writeStore(null);
            }}
            className="inline-flex min-h-10 items-center rounded-pill px-3 text-sm font-bold text-ink-muted underline decoration-2 underline-offset-4 hover:bg-sunken"
          >
            Clear chat
          </button>
        </div>
      ) : null}
    </Shell>
  );
}
