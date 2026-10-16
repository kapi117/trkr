"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Button, Card, Chip, SegmentedControl } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import type { GeneratedWorkout } from "./types";

const GOALS = [
  { value: "longevity", label: "Longevity" },
  { value: "strength", label: "Strength" },
  { value: "hypertrophy", label: "Muscle" },
  { value: "climbing_support", label: "Climbing" },
] as const;
const MINUTES = [
  { value: "20", label: "20" },
  { value: "30", label: "30" },
  { value: "45", label: "45" },
  { value: "60", label: "60" },
  { value: "90", label: "90" },
] as const;
const FOCUS = [
  { value: "full", label: "Full" },
  { value: "upper", label: "Upper" },
  { value: "lower", label: "Lower" },
  { value: "pull", label: "Pull" },
] as const;
const EQUIPMENT = ["barbell", "dumbbell", "kettlebells", "cable", "machine", "bands", "pull-up bar", "bodyweight"];

type Goal = (typeof GOALS)[number]["value"];
type Focus = (typeof FOCUS)[number]["value"];

type Props = {
  /** Start the saved template now. The parent handles resume conflicts. */
  onStart: (templateId: string) => Promise<void>;
  /** Called after a template is saved so the list can refresh. */
  onSaved: () => void;
  defaultOpen?: boolean;
};

export function GenerateWorkout({ onStart, onSaved, defaultOpen }: Props) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const [goal, setGoal] = useState<Goal>("longevity");
  const [minutes, setMinutes] = useState("45");
  const [focus, setFocus] = useState<Focus>("full");
  const [equipment, setEquipment] = useState<string[]>([]);
  const [busy, setBusy] = useState<"generate" | "start" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [result, setResult] = useState<GeneratedWorkout | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const toggle = (e: string) => setEquipment((cur) => (cur.includes(e) ? cur.filter((x) => x !== e) : [...cur, e]));

  async function generate() {
    setBusy("generate");
    setError(null);
    setSaved(false);
    setSavedId(null);
    try {
      const r = await callTool<GeneratedWorkout>("generate_workout", {
        goal,
        minutes: Number(minutes),
        focus,
        ...(equipment.length ? { equipment } : {}),
      });
      setResult(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not generate a workout.");
    } finally {
      setBusy(null);
    }
  }

  async function ensureSaved() {
    if (!result) throw new Error("Nothing to save.");
    if (savedId) return savedId;
    const t = await callTool<{ id: string }>("save_workout_template", { ...result.template });
    setSavedId(t.id);
    onSaved();
    return t.id;
  }

  async function saveOnly() {
    setBusy("save");
    setError(null);
    try {
      await ensureSaved();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the template.");
    } finally {
      setBusy(null);
    }
  }

  async function startNow() {
    setBusy("start");
    setError(null);
    try {
      const id = await ensureSaved();
      await onStart(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the workout.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Card className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold tracking-tight">Generate a workout</h2>
            <p className="mt-1 text-ink-muted">Pick a goal and the time you have. Compound lifts first.</p>
          </div>
          {!open ? (
            <Button variant="secondary" size="icon" className="shrink-0" aria-label="Open generator" onClick={() => setOpen(true)}>
              <Sparkles className="size-5" aria-hidden />
            </Button>
          ) : null}
        </div>

        {open ? (
          <div className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-2">
              <legend className="label-caps pb-2">Goal</legend>
              <div className="flex flex-wrap gap-2">
                {GOALS.map((g) => (
                  <Chip key={g.value} selected={goal === g.value} onClick={() => setGoal(g.value)}>
                    {g.label}
                  </Chip>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-col gap-2">
              <p className="label-caps">Minutes</p>
              <SegmentedControl aria-label="Minutes available" options={MINUTES} value={minutes} onChange={setMinutes} />
            </div>
            <div className="flex flex-col gap-2">
              <p className="label-caps">Focus</p>
              <SegmentedControl aria-label="Focus" options={FOCUS} value={focus} onChange={setFocus} />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="label-caps pb-2">Equipment</legend>
              <div className="flex flex-wrap gap-2">
                {EQUIPMENT.map((e) => (
                  <Chip key={e} selected={equipment.includes(e)} onClick={() => toggle(e)}>
                    {e}
                  </Chip>
                ))}
              </div>
              <p className="text-sm text-ink-muted">Leave all off for a full gym.</p>
            </fieldset>
            {error && !result ? (
              <p role="alert" className="text-sm font-medium text-danger">
                {error}
              </p>
            ) : null}
            <Button size="lg" onClick={generate} loading={busy === "generate"} disabled={busy != null}>
              {result ? "Generate again" : "Generate workout"}
            </Button>
          </div>
        ) : (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Build one
          </Button>
        )}
      </Card>

      {result ? (
        <Card className="flex flex-col gap-4" aria-live="polite">
          <div>
            <h3 className="font-display text-xl font-bold tracking-tight">{result.template.name}</h3>
            <p className="mt-1 text-sm tabular-nums text-ink-muted">About {result.template.estMinutes} min</p>
          </div>
          <p className="max-w-prose text-sm text-ink-muted">{result.rationale}</p>
          {result.exercises.length ? (
            <ol className="flex flex-col">
              {result.exercises.map((x) => (
                <li key={x.exerciseId} className="flex flex-col gap-0.5 border-t border-hairline py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-bold">{x.name}</span>
                    <span className="shrink-0 text-sm tabular-nums text-ink-muted">{x.scheme}</span>
                  </div>
                  <span className="text-sm text-ink-muted">{x.slot}</span>
                  {x.purpose ? <span className="line-clamp-2 text-sm">{x.purpose}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-ink-muted">Nothing matched that equipment. Add more gear and try again.</p>
          )}
          {error ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          ) : null}
          {result.exercises.length ? (
            <div className="flex flex-col gap-3">
              <Button size="lg" onClick={startNow} loading={busy === "start"} disabled={busy != null}>
                Start now
              </Button>
              <Button variant="secondary" onClick={saveOnly} loading={busy === "save"} disabled={busy != null || saved}>
                {saved ? "Saved to templates" : "Save as template"}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
