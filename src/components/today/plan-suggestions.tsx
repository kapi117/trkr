"use client";

import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import type { PlanSuggestion } from "./types";

/**
 * Ways to adjust the rest of the week, under Today's plan. Moving applies to this week only;
 * "Keep as is" hides the suggestion for the week. Nothing here counts or scores.
 */
export function PlanSuggestions({ suggestions, onChanged }: { suggestions: PlanSuggestion[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!suggestions.length) return null;

  async function act(s: PlanSuggestion, apply: boolean) {
    setBusy(`${s.key}:${apply ? "apply" : "keep"}`);
    setError(null);
    try {
      await callTool("move_plan_item", apply ? { moves: s.moves } : { dismiss: s.key });
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the plan. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card as="section" aria-label="Adjust the week" className="mt-4 flex flex-col gap-3">
      <p className="flex items-center gap-2 font-bold">
        <CalendarClock className="size-5" aria-hidden />
        Adjust the week
      </p>
      <ul className="flex flex-col gap-3">
        {suggestions.map((s) => (
          <li key={s.key} className="flex flex-col gap-2 border-t-2 border-hairline pt-3 first:border-t-0 first:pt-0">
            <p className="text-sm">{s.text}</p>
            <div className="flex flex-wrap gap-2">
              {s.moves.length ? (
                <Button size="sm" loading={busy === `${s.key}:apply`} disabled={busy != null} onClick={() => void act(s, true)}>
                  {s.kind === "repeat" && s.moves.length > 1 ? "Swap" : "Move"}
                </Button>
              ) : null}
              <Button variant="secondary" size="sm" loading={busy === `${s.key}:keep`} disabled={busy != null} onClick={() => void act(s, false)}>
                {s.moves.length ? "Keep as is" : "OK"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      <p className="text-xs text-ink-muted">Moves apply to this week only. The usual plan stays in Insights.</p>
    </Card>
  );
}
