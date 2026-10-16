"use client";

import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { callTool } from "@/lib/api-client";
import type { DozenDay } from "@/components/today/types";

/**
 * One-tap Daily Dozen servings. Updates the grid immediately, sends taps one at a
 * time so they land in order, then trusts the server's returned totals.
 */
export function useDozenTaps(
  date: string,
  setDozen: Dispatch<SetStateAction<DozenDay>>,
  onSettled?: () => void,
) {
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const [error, setError] = useState<string | null>(null);

  const adjust = useCallback(
    (key: string, delta: number) => {
      setError(null);
      setDozen((d) => ({
        ...d,
        totalServings: Math.round((d.totalServings + delta) * 100) / 100,
        categories: d.categories.map((c) =>
          c.key === key ? { ...c, servings: Math.max(0, Math.round((c.servings + delta) * 100) / 100) } : c,
        ),
      }));
      pending.current += 1;
      chain.current = chain.current.then(async () => {
        try {
          const next = await callTool<DozenDay>("log_dozen_servings", { date, key, servings: delta });
          // Only apply the server's totals once the last queued tap has landed.
          if (pending.current === 1) setDozen(next);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save that serving.");
          try {
            setDozen(await callTool<DozenDay>("daily_dozen", { date }));
          } catch {
            /* keep optimistic state */
          }
        } finally {
          pending.current -= 1;
          if (pending.current === 0) onSettled?.();
        }
      });
    },
    [date, setDozen, onSettled],
  );

  return { adjust, error };
}
