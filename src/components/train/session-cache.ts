"use client";

import type { ActivityDetail, ExerciseCompact, StartWorkoutResult } from "./types";

// Local copies the live session needs without a connection: the session as last shown
// (with sets logged on this phone) and the exercises seen in search, for an offline add.

const SESSION_PREFIX = "trkr.session.";
const EXERCISES = "trkr.exercises.v1";
const KEEP_MS = 3 * 24 * 3600 * 1000;
const EXERCISE_LIMIT = 400;

export type CachedSession = {
  res: StartWorkoutResult;
  /** Finished on this phone; the finish may still be waiting to sync */
  finished?: { detail: ActivityDetail; prevBest: Record<string, number> };
  savedAt: number;
};

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the screen still works, it just won't survive a reload offline
  }
}

export const readSession = (id: string) => read<CachedSession>(SESSION_PREFIX + id);

export function writeSession(id: string, data: Omit<CachedSession, "savedAt">) {
  write(SESSION_PREFIX + id, { ...data, savedAt: Date.now() });
}

/** Drop copies of old sessions. */
export function pruneSessions(keep: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(SESSION_PREFIX) || key === SESSION_PREFIX + keep) continue;
      const s = read<CachedSession>(key);
      if (!s || Date.now() - s.savedAt > KEEP_MS) localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

/** Remember exercises from search results so the search sheet has something offline. */
export function rememberExercises(rows: ExerciseCompact[]) {
  if (!rows.length) return;
  const map = new Map((read<ExerciseCompact[]>(EXERCISES) ?? []).map((r) => [r.id, r]));
  for (const r of rows) {
    map.delete(r.id);
    map.set(r.id, r);
  }
  write(EXERCISES, [...map.values()].slice(-EXERCISE_LIMIT));
}

/** Offline search over remembered exercises: every word must match the name, muscle or gear. */
export function searchRemembered(query: string, limit = 30): ExerciseCompact[] {
  const rows = (read<ExerciseCompact[]>(EXERCISES) ?? []).filter((r) => !r.hidden).reverse();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length
    ? rows.filter((r) => {
        const hay = [r.name, r.equipment ?? "", ...r.primaryMuscles, ...r.tags].join(" ").toLowerCase();
        return words.every((w) => hay.includes(w));
      })
    : rows;
  return hits.slice(0, limit);
}
