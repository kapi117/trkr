"use client";

import { useState } from "react";
import { Button, Chip, Sheet, Textarea } from "@/components/ui";

type Props = {
  open: boolean;
  onClose: () => void;
  totalSets: number;
  onFinish: (input: { rpe?: number; notes?: string }) => Promise<void>;
  onDiscard: () => Promise<void>;
};

export function FinishSheet({ open, onClose, totalSets, onFinish, onDiscard }: Props) {
  const [rpe, setRpe] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"finish" | "discard" | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "finish" | "discard") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "finish") await onFinish({ rpe: rpe ?? undefined, notes: notes.trim() || undefined });
      else await onDiscard();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(null);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Finish workout">
      <div className="flex flex-col gap-5">
        <p className="text-ink-muted">
          {totalSets === 0
            ? "No sets logged yet. You can finish anyway, or discard this session."
            : `${totalSets} working ${totalSets === 1 ? "set" : "sets"} logged. Add how it felt, or skip it.`}
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="label-caps pb-2">Effort, 1 easy to 10 nothing left</legend>
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <Chip
                key={n}
                selected={rpe === n}
                onClick={() => setRpe((cur) => (cur === n ? null : n))}
                className="justify-center px-0 tabular-nums"
              >
                {n}
              </Chip>
            ))}
          </div>
        </fieldset>
        <Textarea
          label="Notes"
          placeholder="Anything worth remembering"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-3">
          <Button size="lg" onClick={() => run("finish")} loading={busy === "finish"} disabled={busy != null}>
            Save workout
          </Button>
          {totalSets === 0 ? (
            confirmDiscard ? (
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={() => setConfirmDiscard(false)} disabled={busy != null}>
                  Keep it
                </Button>
                <Button variant="danger" className="flex-1" onClick={() => run("discard")} loading={busy === "discard"} disabled={busy != null}>
                  Discard
                </Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDiscard(true)} disabled={busy != null}>
                Discard session
              </Button>
            )
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}
