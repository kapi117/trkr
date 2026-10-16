"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type State<T> = { key: string; data: T | null; error: string | null } | null;

/** Load async data when `key` changes and on demand. Errors become a message, never a throw. */
export function useLoad<T>(fn: () => Promise<T>, key: string) {
  const [state, setState] = useState<State<T>>(null);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);

  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let live = true;
    fnRef
      .current()
      .then((data) => live && setState({ key, data, error: null }))
      .catch((e: unknown) =>
        live && setState({ key, data: null, error: e instanceof Error ? e.message : "Something went wrong." }),
      );
    return () => {
      live = false;
    };
  }, [key, tick]);

  const reload = useCallback(() => {
    setState(null);
    setTick((t) => t + 1);
  }, []);

  const setData = useCallback((data: T) => setState({ key, data, error: null }), [key]);

  const current = state && state.key === key ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: current == null,
    reload,
    setData,
  };
}

/** Re-render on an interval while `active`. Returns Date.now(). */
export function useNow(intervalMs: number, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [intervalMs, active]);
  return now;
}
