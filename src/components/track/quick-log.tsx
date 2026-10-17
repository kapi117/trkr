"use client";

import { Check, Pencil, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { EntrySheet } from "./entry-sheet";
import { TrackerGlyph } from "./icons";
import type { TrackerEntry, TrackerRow } from "./types";

const CONFIRM_MS = 7000;

/**
 * One-tap logging. Count and boolean trackers log immediately and show an inline
 * "Logged, Undo" for a few seconds. Everything else opens a small sheet first.
 * `chip` fills a grid cell with the tracker name (Today); `row` is just the button.
 */
export function QuickLog({
  tracker,
  tz,
  layout = "row",
  onChanged,
}: {
  tracker: TrackerRow;
  tz: string;
  layout?: "row" | "chip";
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logged, setLogged] = useState<TrackerEntry | null>(null);
  const [sheet, setSheet] = useState<"new" | "details" | null>(null);
  const [detail, setDetail] = useState<TrackerEntry | undefined>();
  const timer = useRef<number | undefined>(undefined);
  const immediate = tracker.kind === "count" || tracker.kind === "boolean";

  const confirm = useCallback((entry: TrackerEntry) => {
    setLogged(entry);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLogged(null), CONFIRM_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function tap() {
    if (!immediate) {
      setSheet("new");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      confirm(await callTool<TrackerEntry>("log_entry", { tracker: tracker.key }));
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not log. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!logged) return;
    setBusy(true);
    try {
      await callTool("delete_entry", { id: logged.id });
      window.clearTimeout(timer.current);
      setLogged(null);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not undo. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const chip = layout === "chip";

  return (
    <div className={cn("min-w-0", chip ? "w-full" : "shrink-0")}>
      {logged ? (
        <div
          role="status"
          className={cn(
            "flex min-h-12 items-center gap-1 rounded-pill border-2 border-line bg-sunken pr-1 pl-3",
            chip && "w-full",
          )}
        >
          <Check className="size-5 shrink-0" aria-hidden />
          <span className={cn("min-w-0 flex-1 truncate text-sm font-bold", !chip && tracker.fields.length > 0 && "sr-only")}>
            {chip ? `${tracker.name} logged` : "Logged"}
          </span>
          {tracker.fields.length ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Add details"
              onClick={() => {
                window.clearTimeout(timer.current);
                setDetail(logged);
                setSheet("details");
              }}
              className="px-3"
            >
              <Pencil className="size-4" aria-hidden />
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => void undo()} loading={busy} className="px-3">
            Undo
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          loading={busy}
          onClick={() => void tap()}
          aria-label={`Log ${tracker.name}`}
          className={cn(chip && "w-full justify-start px-4")}
        >
          {chip ? <TrackerGlyph icon={tracker.icon} kind={tracker.kind} className="size-5 shrink-0" /> : <Plus className="size-5" aria-hidden />}
          {chip ? <span className="min-w-0 truncate">{tracker.name}</span> : "Log"}
        </Button>
      )}
      {error ? (
        <p role="alert" className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}

      <EntrySheet
        open={sheet !== null}
        onClose={() => {
          setSheet(null);
          if (logged) confirm(logged);
        }}
        tracker={tracker}
        entry={sheet === "details" ? detail : undefined}
        lastValue={tracker.lastEntry?.value}
        tz={tz}
        onSaved={(saved) => {
          if (sheet === "new" && saved) confirm(saved);
          onChanged();
        }}
      />
    </div>
  );
}
