"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { FormError } from "@/components/log/fields";
import { num } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import type { NutritionTargets } from "@/components/food/macros";

const FIELDS = [
  { key: "calories", label: "Calories (kcal)" },
  { key: "proteinG", label: "Protein (g)" },
  { key: "carbsG", label: "Carbs (g)" },
  { key: "fatG", label: "Fat (g)" },
  { key: "fiberG", label: "Fibre (g)" },
] as const;

/** Daily calorie and macro targets used by the Food screen and the assistant. */
export function NutritionTargetsSettings({ initial }: { initial: NutritionTargets }) {
  const [targets, setTargets] = useState(initial);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, String(Math.round(initial[f.key]))])));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    const patch: Record<string, number> = {};
    for (const f of FIELDS) {
      const n = num(values[f.key]);
      if (n != null && Math.round(n) !== Math.round(targets[f.key])) patch[f.key] = n;
    }
    const ok = await run(async () => {
      const next = await callTool<NutritionTargets>("save_nutrition_targets", patch);
      setTargets(next);
      setValues(Object.fromEntries(FIELDS.map((f) => [f.key, String(Math.round(next[f.key]))])));
    });
    if (ok) setSaved(true);
  }

  return (
    <section aria-labelledby="nutrition-h">
      <h2 id="nutrition-h" className="font-display text-2xl font-extrabold tracking-tight">
        Nutrition targets
      </h2>
      <p className="mt-1 max-w-prose text-ink-muted">
        Defaults suit a light, active adult training most days: about 2,500 kcal, fat near a quarter of energy, carbs filling the rest. Adjust them to your size and activity. Protein is your
        protein goal{targets.proteinFromGoal ? "" : " (no protein goal is set, so it is stored here)"}.
      </p>
      <Card className="mt-4">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            {FIELDS.map((f) => (
              <Input
                key={f.key}
                label={f.label}
                inputMode="numeric"
                value={values[f.key]}
                onChange={(e) => {
                  setSaved(false);
                  setValues((v) => ({ ...v, [f.key]: e.target.value }));
                }}
              />
            ))}
          </div>
          <FormError message={error} />
          <div className="flex items-center gap-3">
            <Button type="submit" loading={busy}>
              Save targets
            </Button>
            <p className="text-sm text-ink-muted" aria-live="polite">
              {saved ? "Saved." : null}
            </p>
          </div>
        </form>
      </Card>
    </section>
  );
}
