"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useNow } from "./use-load";

type Rest = { endsAt: number; total: number; label: string } | null;

function buzz() {
  try {
    navigator.vibrate?.([220, 110, 220]);
  } catch {
    // vibration is a nicety, not a requirement
  }
}

/** Rest countdown driven by an end timestamp, so it stays right when the tab sleeps. */
export function useRestTimer() {
  const [rest, setRest] = useState<Rest>(null);
  const [finished, setFinished] = useState(false);
  const now = useNow(250, rest != null && !finished);
  const buzzed = useRef(false);

  const start = useCallback((seconds: number, label: string) => {
    buzzed.current = false;
    setFinished(false);
    setRest({ endsAt: Date.now() + seconds * 1000, total: seconds, label });
  }, []);

  const addTime = useCallback((seconds: number) => {
    buzzed.current = false;
    setFinished(false);
    setRest((r) =>
      r ? { ...r, endsAt: Math.max(r.endsAt, Date.now()) + seconds * 1000, total: r.total + seconds } : r,
    );
  }, []);

  const stop = useCallback(() => {
    setRest(null);
    setFinished(false);
  }, []);

  const remainingMs = rest ? Math.max(0, rest.endsAt - now) : 0;
  const done = rest != null && remainingMs === 0;

  useEffect(() => {
    if (done && !buzzed.current) {
      buzzed.current = true;
      setFinished(true);
      buzz();
    }
  }, [done]);

  return {
    active: rest != null,
    done: finished || done,
    remainingS: Math.ceil(remainingMs / 1000),
    ratio: rest ? Math.min(1, remainingMs / (rest.total * 1000)) : 0,
    label: rest?.label ?? "",
    start,
    addTime,
    stop,
  };
}

export type RestTimer = ReturnType<typeof useRestTimer>;
