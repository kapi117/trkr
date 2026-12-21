"use client";

import { Check, Plus, Settings2, SlidersHorizontal, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { FormSheet } from "@/components/log/fields";
import type { Meal } from "@/components/today/types";
import { MealForm } from "./meal-form";
import { macroLine } from "./macros";

export type Usual = {
  id: string;
  label: string;
  mealName: string | null;
  description: string | null;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  dozen: Record<string, number>;
  entries: { tracker: string; value?: number; note?: string }[];
  useCount: number;
};

type Logged = { usual: string; usualId: string; meal: Meal | null; entries: { id: string }[] };

/**
 * One-tap usuals: the morning porridge, the supplements routine. A tap logs the meal and
 * its tracker entries; the confirmation offers an undo instead of asking first.
 */
export function UsualsRow({
  initial,
  onLogged,
  hideWhenEmpty,
  className,
  tz,
}: {
  initial?: Usual[];
  /** The user's timezone, for the adjust sheet's time field. */
  tz: string;
  onLogged?: () => void;
  /** On Today an empty row is noise; Food shows how to make one instead. */
  hideWhenEmpty?: boolean;
  className?: string;
}) {
  const [usuals, setUsuals] = useState<Usual[] | null>(initial ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [last, setLast] = useState<Logged | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const [adjusting, setAdjusting] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsuals(await callTool<Usual[]>("list_usuals", {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your usuals.");
    }
  }, []);

  // Today does not load usuals on the server, so fetch them once here
  useEffect(() => {
    if (initial) return;
    let live = true;
    callTool<Usual[]>("list_usuals", {})
      .then((rows) => live && setUsuals(rows))
      .catch(() => {
        /* the row simply stays hidden */
      });
    return () => {
      live = false;
    };
  }, [initial]);

  async function log(u: Usual) {
    setBusyId(u.id);
    setError(null);
    try {
      const r = await callTool<Omit<Logged, "usualId">>("log_usual", { id: u.id });
      setLast({ ...r, usualId: u.id });
      onLogged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not log that.");
    } finally {
      setBusyId(null);
    }
  }

  async function undo() {
    if (!last) return;
    setError(null);
    try {
      if (last.meal) await callTool("delete_meal", { id: last.meal.id });
      for (const e of last.entries) await callTool("delete_entry", { id: e.id });
      setLast(null);
      onLogged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not undo.");
    }
  }

  if (usuals == null) return null;
  if (!usuals.length && hideWhenEmpty) return null;

  return (
    <section aria-labelledby="usuals-h" className={className}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="usuals-h" className="font-display text-xl font-extrabold tracking-tight">
          Usuals
        </h2>
        {usuals.length ? (
          <Button variant="ghost" size="sm" onClick={() => setManage(true)}>
            <Settings2 className="size-4" aria-hidden />
            Edit
          </Button>
        ) : null}
      </div>
      {usuals.length ? (
        <ul className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-2" aria-label="Log a usual with one tap">
          {usuals.map((u) => {
            const done = last?.usual === u.label;
            return (
              <li key={u.id} className="shrink-0">
                <button
                  type="button"
                  disabled={busyId === u.id}
                  onClick={() => void log(u)}
                  aria-label={`Log ${u.label}${u.calories != null ? `, ${u.calories} kcal` : ""}`}
                  className={cn(
                    "nb-press nb-press-sm flex min-h-12 items-center gap-2 rounded-pill border-2 border-line px-4 font-display font-bold shadow-nb-sm disabled:opacity-60",
                    done ? "bg-nutrition text-on-accent" : "bg-surface",
                  )}
                >
                  {done ? <Check className="size-5" aria-hidden /> : <Plus className="size-5" aria-hidden />}
                  {u.label}
                  {u.calories != null ? <span className="text-sm font-medium tabular-nums opacity-75">{u.calories}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 max-w-prose text-sm text-ink-muted">
          Meals you repeat, like the morning porridge, can be one tap. Open a logged meal and choose Save as a usual, or ask the assistant to make one (it can include the supplements routine too).
        </p>
      )}
      <div className="min-h-6 text-sm" aria-live="polite">
        {last ? (
          <p className="flex flex-wrap items-center gap-x-3">
            <span>
              Logged <strong>{last.usual}</strong>
              {last.entries.length ? ` and ${last.entries.length} tracker ${last.entries.length === 1 ? "entry" : "entries"}` : ""}.
            </span>
            <button type="button" onClick={() => void undo()} className="inline-flex min-h-10 items-center gap-1 font-bold underline underline-offset-4">
              <Undo2 className="size-4" aria-hidden />
              Undo
            </button>
            {last.meal ? (
              <button type="button" onClick={() => setAdjusting(true)} className="inline-flex min-h-10 items-center gap-1 font-bold underline underline-offset-4">
                <SlidersHorizontal className="size-4" aria-hidden />
                Adjust
              </button>
            ) : null}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>

      <FormSheet open={adjusting} onClose={() => setAdjusting(false)} title={`Adjust ${last?.usual ?? ""}`}>
        {last?.meal ? (
          <MealForm
            key={last.meal.id}
            meal={last.meal}
            tz={tz}
            usual={{ id: last.usualId, label: last.usual }}
            onDone={() => {
              setAdjusting(false);
              setLast(null);
              onLogged?.();
              void load();
            }}
          />
        ) : null}
      </FormSheet>

      <FormSheet open={manage} onClose={() => setManage(false)} title="Usuals">
        <ul className="flex flex-col divide-y divide-hairline border-y-2 border-line">
          {usuals.map((u) => (
            <li key={u.id} className="flex items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{u.label}</span>
                <span className="block text-sm text-ink-muted">
                  {[u.description, macroLine(u), u.entries.length ? u.entries.map((e) => e.tracker).join(", ") : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${u.label}`}
                onClick={async () => {
                  try {
                    await callTool("delete_usual", { id: u.id });
                    await load();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not remove it.");
                  }
                }}
              >
                <Trash2 className="size-5" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-muted">To change one, log it, tap Adjust and tick &ldquo;Make this my usual&rdquo;. Or ask the assistant, for example &ldquo;porridge with oat milk, no chia&rdquo;.</p>
      </FormSheet>
    </section>
  );
}
