"use client";

import { useState, type FormEvent } from "react";
import { Button, Chip, Input, Textarea } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DOZEN } from "@/lib/dozen";
import { DeleteButton, FormError } from "@/components/log/fields";
import { fromLocalInput, num, toLocalInput } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import type { Meal } from "@/components/today/types";

const MEAL_NAMES = ["Breakfast", "Lunch", "Dinner", "Snack"] as const;

/** Daily Dozen servings entered as numbers. Exercise is automatic, so it is left out. */
function DozenFields({
  values,
  onChange,
}: {
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <details className="group rounded-md border-2 border-line bg-surface">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 font-display font-bold">
        Daily Dozen servings
        <span className="text-sm font-medium text-ink-muted">Optional</span>
      </summary>
      <div className="grid grid-cols-2 gap-3 border-t-2 border-hairline p-4">
        {DOZEN.filter((d) => d.key !== "exercise").map((d) => (
          <Input
            key={d.key}
            label={d.label}
            inputMode="decimal"
            placeholder="0"
            value={values[d.key] ?? ""}
            onChange={(e) => onChange(d.key, e.target.value)}
          />
        ))}
      </div>
    </details>
  );
}

export function MealForm({
  meal,
  tz,
  date,
  today,
  onDone,
}: {
  meal?: Meal;
  tz: string;
  /** Day the meal belongs to when adding for a day other than today. */
  date?: string;
  today?: string;
  onDone: () => void;
}) {
  const [description, setDescription] = useState(meal?.description ?? "");
  const [name, setName] = useState<string>(meal?.name ? meal.name[0].toUpperCase() + meal.name.slice(1) : "");
  const [when, setWhen] = useState(() =>
    meal
      ? toLocalInput(meal.eatenAt, tz)
      : date && date !== today
        ? `${date}T12:00`
        : toLocalInput(new Date(), tz),
  );
  const [protein, setProtein] = useState(meal?.proteinG != null ? String(meal.proteinG) : "");
  const [calories, setCalories] = useState(meal?.calories != null ? String(meal.calories) : "");
  const [dozen, setDozen] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(meal?.dozen ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const { busy, error, run, setError } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!description.trim()) {
      setError("Describe what you ate.");
      return;
    }
    const dz: Record<string, number> = {};
    for (const [k, v] of Object.entries(dozen)) {
      const n = num(v);
      if (n && n > 0) dz[k] = n;
    }
    const payload = {
      description: description.trim(),
      name: name ? name.toLowerCase() : undefined,
      eatenAt: fromLocalInput(when, tz),
      proteinG: num(protein),
      calories: calories.trim() ? Math.round(num(calories) ?? 0) : undefined,
      dozen: dz,
    };
    const ok = await run(() => (meal ? callTool("update_meal", { id: meal.id, ...payload }) : callTool("log_meal", payload)));
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Textarea
        label="What did you eat"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Oats with berries, flax and soy milk"
        rows={2}
        required
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Meal type">
        {MEAL_NAMES.map((n) => (
          <Chip key={n} selected={name === n} onClick={() => setName(name === n ? "" : n)}>
            {n}
          </Chip>
        ))}
      </div>
      <Input label="When" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Protein (g)" inputMode="decimal" value={protein} onChange={(e) => setProtein(e.target.value)} />
        <Input label="Calories" inputMode="numeric" value={calories} onChange={(e) => setCalories(e.target.value)} />
      </div>
      <DozenFields values={dozen} onChange={(k, v) => setDozen((d) => ({ ...d, [k]: v }))} />
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="submit" size="lg" loading={busy}>
          {meal ? "Save meal" : "Add meal"}
        </Button>
        {meal ? (
          <DeleteButton
            busy={busy}
            onConfirm={async () => {
              if (await run(() => callTool("delete_meal", { id: meal.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}
