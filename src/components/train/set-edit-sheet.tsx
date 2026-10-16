"use client";

import { useState } from "react";
import { Button, Chip, Sheet } from "@/components/ui";
import { fmtNum } from "./format";
import { Stepper } from "./stepper";
import type { SetEntry } from "./types";

type Patch = { reps?: number; weightKg?: number; durationS?: number; rpe?: number; isWarmup: boolean };

type Props = {
  set: SetEntry | null;
  timed: boolean;
  onClose: () => void;
  onSave: (set: SetEntry, patch: Patch) => Promise<void>;
  onDelete: (set: SetEntry) => Promise<void>;
};

export function SetEditSheet({ set, timed, onClose, onSave, onDelete }: Props) {
  return (
    <Sheet open={set != null} onClose={onClose} title={set ? `Edit set ${set.setIndex}` : "Edit set"}>
      {set ? <Body key={set.id} set={set} timed={timed} onClose={onClose} onSave={onSave} onDelete={onDelete} /> : null}
    </Sheet>
  );
}

function Body({ set, timed, onClose, onSave, onDelete }: Omit<Props, "set"> & { set: SetEntry }) {
  const [weight, setWeight] = useState(set.weightKg ? fmtNum(set.weightKg) : "");
  const [amount, setAmount] = useState(String((timed ? set.durationS : set.reps) ?? ""));
  const [rpe, setRpe] = useState(set.rpe ? fmtNum(set.rpe) : "");
  const [warm, setWarm] = useState(set.isWarmup);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const a = Number.parseInt(amount, 10);
    const w = Number.parseFloat(weight.replace(",", "."));
    const r = Number.parseFloat(rpe.replace(",", "."));
    if (!Number.isFinite(a) || a < 0) {
      setError(timed ? "Enter the hold time in seconds." : "Enter the reps.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      await onSave(set, {
        ...(timed ? { reps: 1, durationS: Math.max(1, a) } : { reps: a }),
        weightKg: Number.isFinite(w) && w > 0 ? w : 0,
        ...(Number.isFinite(r) && r >= 1 && r <= 10 ? { rpe: r } : {}),
        isWarmup: warm,
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the set.");
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    setError(null);
    try {
      await onDelete(set);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the set.");
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Stepper label="Weight" unit="kg" value={weight} onChange={setWeight} step={2.5} decimal placeholder="BW" />
      <Stepper
        label={timed ? "Seconds" : "Reps"}
        value={amount}
        onChange={setAmount}
        step={timed ? 5 : 1}
      />
      <Stepper label="Effort (RPE, optional)" value={rpe} onChange={setRpe} step={0.5} min={1} max={10} decimal placeholder="1 to 10" />
      <div>
        <Chip selected={warm} onClick={() => setWarm((w) => !w)}>
          Warm-up set
        </Chip>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-3">
        <Button size="lg" onClick={save} loading={busy === "save"} disabled={busy != null}>
          Save set
        </Button>
        {confirm ? (
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setConfirm(false)} disabled={busy != null}>
              Keep it
            </Button>
            <Button variant="danger" className="flex-1" onClick={remove} loading={busy === "delete"} disabled={busy != null}>
              Delete set
            </Button>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setConfirm(true)} disabled={busy != null}>
            Delete set
          </Button>
        )}
      </div>
    </div>
  );
}
