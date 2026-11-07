"use client";

import { useSyncExternalStore } from "react";
import { callTool, ToolCallError } from "@/lib/api-client";
import { Outbox, SendFailure, localStorageStore, type OutboxState } from "./outbox";

// The browser side of the outbox: one queue per page, persisted in localStorage, sent with
// a short timeout and retried with backoff, on reconnect and when the app comes back.

/** A hung request on a weak signal gives up after this and waits for the next retry. */
const WRITE_TIMEOUT_MS = 8000;
const RETRY_MS = [2000, 5000, 10_000, 20_000, 30_000];

let box: Outbox | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryStep = 0;

const send = async (tool: string, input: Record<string, unknown>) => {
  if (!isOnline()) throw new SendFailure("Offline", null, true);
  try {
    return await callTool(tool, input, { timeoutMs: WRITE_TIMEOUT_MS, redirectOnAuth: false });
  } catch (e) {
    throw new SendFailure(e instanceof Error ? e.message : "Failed", e instanceof ToolCallError ? e.status : null);
  }
};

export function getOutbox(): Outbox {
  if (box) return box;
  const storage =
    typeof window === "undefined" ? { load: () => [], save: () => {} } : localStorageStore("trkr.outbox.v1");
  box = new Outbox(storage, send);
  if (typeof window !== "undefined") {
    window.addEventListener("online", () => void syncNow());
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void syncNow());
    if (box.getState().pending) void syncNow();
  }
  return box;
}

/** Send what is queued now. Schedules a retry with backoff while the network is down. */
export async function syncNow(): Promise<OutboxState> {
  const b = getOutbox();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const state = await b.flush();
  if (state.blocked === "network") {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void syncNow(), RETRY_MS[Math.min(retryStep++, RETRY_MS.length - 1)]);
  } else {
    retryStep = 0;
  }
  return state;
}

/** Queue a write for a live session and try to send it straight away. */
export function queueWrite(tool: string, activityId: string, input: Record<string, unknown>) {
  getOutbox().enqueue(tool, activityId, input);
  void syncNow();
}

const serverState: OutboxState = { pending: 0, syncing: false, blocked: null, rejected: [] };

export function useOutbox(): OutboxState {
  const b = getOutbox();
  return useSyncExternalStore(b.subscribe, b.getState, () => serverState);
}

function subscribeOnline(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

/** The phone's own view of the network. True during SSR. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export const isOnline = () => typeof navigator === "undefined" || navigator.onLine;

/** A v4 uuid made on the phone, so a set has its real id before the server sees it. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
