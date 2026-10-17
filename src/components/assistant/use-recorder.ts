"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type RecorderState = "idle" | "recording";

const MAX_SECONDS = 90;
const MIN_MS = 600;
// Peak loudness (RMS, 0..1) below which a recording is treated as silence and never transcribed
const SILENCE_RMS = 0.015;

export type AudioMeta = { seconds: number; peakRms: number };

const subscribeNone = () => () => {};
const canRecord = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

function pickMime() {
  if (typeof MediaRecorder === "undefined") return undefined;
  // Safari/iOS records audio/mp4; Chrome and Firefox prefer webm/opus.
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return undefined;
}

/**
 * Tap-to-start, tap-to-stop recording. `onAudio` gets the finished blob and its length and
 * peak loudness (never for recordings under 0.6s, silent ones, or after unmount). Auto-stops after 90s.
 */
export function useRecorder(onAudio: (blob: Blob, meta: AudioMeta) => void, onError: (message: string) => void) {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);
  // false on the server and during hydration, then the real answer
  const supported = useSyncExternalStore(subscribeNone, canRecord, () => false);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cbRef = useRef({ onAudio, onError });
  const aliveRef = useRef(true);

  useEffect(() => {
    cbRef.current = { onAudio, onError };
  });

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      const rec = recRef.current;
      if (rec && rec.state !== "inactive") rec.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }, []);

  const start = useCallback(async () => {
    if (recRef.current && recRef.current.state !== "inactive") return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      cbRef.current.onError("Microphone access is blocked. Allow it in your browser settings, or type instead.");
      return;
    }
    const mime = pickMime();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      cbRef.current.onError("Recording is not supported in this browser. Type instead.");
      return;
    }
    const chunks: BlobPart[] = [];
    const startedAt = Date.now();
    // Measure loudness so silence never reaches the transcriber (models invent speech from silence)
    let peakRms = 0;
    let audioCtx: AudioContext | null = null;
    let levelTimer: ReturnType<typeof setInterval> | null = null;
    try {
      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      levelTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        peakRms = Math.max(peakRms, Math.sqrt(sum / buf.length));
      }, 100);
    } catch {
      peakRms = 1; // can't measure: don't block
    }
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (levelTimer) clearInterval(levelTimer);
      void audioCtx?.close();
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      recRef.current = null;
      if (!aliveRef.current) return;
      setState("idle");
      setElapsed(0);
      const ms = Date.now() - startedAt;
      if (ms < MIN_MS || !chunks.length) return;
      if (peakRms < SILENCE_RMS) {
        cbRef.current.onError("Didn't hear anything. Nothing was sent.");
        return;
      }
      cbRef.current.onAudio(new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" }), { seconds: ms / 1000, peakRms });
    };
    streamRef.current = stream;
    recRef.current = rec;
    rec.start();
    setState("recording");
    setElapsed(0);
    timerRef.current = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(s);
      if (s >= MAX_SECONDS) stop();
    }, 250);
  }, [stop]);

  return { state, elapsed, supported, start, stop };
}
