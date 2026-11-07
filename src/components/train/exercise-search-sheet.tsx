"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Sheet, Skeleton } from "@/components/ui";
import { callTool, isNetworkError } from "@/lib/api-client";
import { rememberExercises, searchRemembered } from "./session-cache";
import { ExerciseImage } from "./exercise-image";
import type { ExerciseCompact } from "./types";

type Props = {
  open: boolean;
  onClose: () => void;
  onPick: (ex: ExerciseCompact) => void;
  title?: string;
};

/** Search the library. With no query it lists the curated staples. */
export function ExerciseSearchSheet({ open, onClose, onPick, title = "Add exercise" }: Props) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ExerciseCompact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  // Hidden exercises stay out of search until asked for, so they can be found and shown again
  const [showHidden, setShowHidden] = useState(false);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    const q = query.trim() || undefined;
    const t = setTimeout(
      () => {
        callTool<ExerciseCompact[]>(
          "search_exercises",
          {
            query: q,
            limit: 30,
            ...(showHidden ? (q ? { includeHidden: true } : { hiddenOnly: true }) : {}),
          },
          { timeoutMs: 5000 },
        )
          .then((r) => {
            if (mine !== seq.current) return;
            setRows(r);
            setError(null);
            setOffline(false);
            if (!showHidden) rememberExercises(r);
          })
          .catch((e: unknown) => {
            if (mine !== seq.current) return;
            if (isNetworkError(e) && !showHidden) {
              // Offline: search the exercises this phone has seen before
              setRows(searchRemembered(q ?? ""));
              setError(null);
              setOffline(true);
              return;
            }
            setError(e instanceof Error ? e.message : "Search failed.");
          });
      },
      query ? 220 : 0,
    );
    return () => clearTimeout(t);
  }, [query, open, showHidden]);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => input.current?.focus(), 350);
      return () => clearTimeout(t);
    }
  }, [open]);

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-muted" aria-hidden />
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, muscle or gear"
            aria-label="Search exercises"
            enterKeyHint="search"
            className="min-h-12 w-full rounded-md border-2 border-line bg-surface pl-12 pr-4 text-base shadow-nb-sm focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--canvas),0_0_0_6px_var(--focus)]"
          />
        </div>

        {offline ? <p className="text-sm text-ink-muted">Offline. Showing exercises saved on this phone.</p> : null}

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : rows == null ? (
          <div className="flex flex-col gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-ink-muted">
            {showHidden && !query ? "No hidden exercises." : "Nothing matches. Try a muscle, like lats, or a piece of gear."}
          </p>
        ) : (
          <ul className="flex flex-col">
            {!query && !offline ? <li className="label-caps pb-2 text-ink-muted">{showHidden ? "Hidden" : "Staples"}</li> : null}
            {rows.map((r) => (
              <li key={r.id} className="border-t border-hairline first:border-t-0">
                <button
                  type="button"
                  onClick={() => onPick(r)}
                  className="flex min-h-16 w-full items-center gap-3 py-2 text-left active:bg-sunken"
                >
                  <ExerciseImage src={r.image} alt="" className="size-12" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{r.name}</span>
                    <span className="block truncate text-sm text-ink-muted">
                      {[r.hidden ? "Hidden" : null, r.equipment, r.primaryMuscles[0]].filter(Boolean).join(", ")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          onClick={() => setShowHidden((v) => !v)}
          aria-pressed={showHidden}
          className="min-h-12 self-start text-sm font-bold underline underline-offset-4"
        >
          {showHidden ? "Back to all exercises" : "Show hidden exercises"}
        </button>
      </div>
    </Sheet>
  );
}
