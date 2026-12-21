"use client";

import { Plus, Star, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Button, Chip, Input, Textarea } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DOZEN } from "@/lib/dozen";
import { DeleteButton, FormError } from "@/components/log/fields";
import { fromLocalInput, num, toLocalInput } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import type { Meal, MealItem } from "@/components/today/types";
import { FoodSearch, type PickedItem } from "./food-search";
import { macroLine } from "./macros";

const MEAL_NAMES = ["Breakfast", "Lunch", "Dinner", "Snack"] as const;
const MACROS = [
  { key: "calories", label: "Calories", mode: "numeric" },
  { key: "proteinG", label: "Protein (g)", mode: "decimal" },
  { key: "carbsG", label: "Carbs (g)", mode: "decimal" },
  { key: "fatG", label: "Fat (g)", mode: "decimal" },
  { key: "fiberG", label: "Fibre (g)", mode: "decimal" },
] as const;
type MacroKey = (typeof MACROS)[number]["key"];

const r1 = (n: number) => Math.round(n * 10) / 10;
const fmtN = (key: MacroKey, n: number) => String(key === "calories" ? Math.round(n) : r1(n));

/** Sum of one macro over items; null when no item has it. */
function itemSum(items: MealItem[], key: MacroKey) {
  const vals = items.map((i) => i[key]).filter((v): v is number => typeof v === "number");
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
}

function dozenSum(items: MealItem[]) {
  const out: Record<string, number> = {};
  for (const i of items) for (const [k, v] of Object.entries(i.dozen ?? {})) out[k] = Math.round(((out[k] ?? 0) + v) * 100) / 100;
  return out;
}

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
  usual,
  onDone,
}: {
  meal?: Meal;
  tz: string;
  /** Day the meal belongs to when adding for a day other than today. */
  date?: string;
  today?: string;
  /** Opened right after logging a usual: offers to keep the changes as its new default. */
  usual?: { id: string; label: string };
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
  const initialItems = useMemo(() => (meal?.items ?? []) as MealItem[], [meal]);
  const [items, setItems] = useState<(MealItem | PickedItem)[]>(initialItems);
  // Whatever the meal had beyond its listed foods (an estimate from the assistant, say),
  // so adding a food adds to the totals instead of replacing them
  const base = useMemo(() => {
    const out = {} as Record<MacroKey, number>;
    for (const m of MACROS) out[m.key] = Math.max(0, (meal?.[m.key] ?? 0) - (itemSum(initialItems, m.key) ?? 0));
    return out;
  }, [meal, initialItems]);
  const baseDozen = useMemo(() => {
    const listed = dozenSum(initialItems);
    return Object.fromEntries(Object.entries(meal?.dozen ?? {}).map(([k, v]) => [k, Math.max(0, r1(v - (listed[k] ?? 0)))]));
  }, [meal, initialItems]);
  const [macros, setMacros] = useState<Record<MacroKey, string>>(() =>
    Object.fromEntries(MACROS.map((m) => [m.key, meal?.[m.key] != null ? fmtN(m.key, meal[m.key] as number) : ""])) as Record<MacroKey, string>,
  );
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [dozen, setDozen] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(meal?.dozen ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const [searching, setSearching] = useState(false);
  const [usualLabel, setUsualLabel] = useState<string | null>(null);
  const [usualSaved, setUsualSaved] = useState(false);
  const [updateUsual, setUpdateUsual] = useState(false);
  const { busy, error, run, setError } = useAsync();

  /** Recompute totals and servings from the item list, leaving fields the user typed alone. */
  function applyItems(next: (MealItem | PickedItem)[]) {
    setItems(next);
    setMacros((prev) => {
      const out = { ...prev };
      for (const m of MACROS) {
        if (touched.has(m.key)) continue;
        const s = itemSum(next, m.key);
        out[m.key] = s == null && !base[m.key] ? "" : fmtN(m.key, base[m.key] + (s ?? 0));
      }
      return out;
    });
    if (!touched.has("dozen")) {
      const sum = dozenSum(next);
      const keys = new Set([...Object.keys(baseDozen), ...Object.keys(sum)]);
      setDozen(Object.fromEntries([...keys].map((k) => [k, String(r1((baseDozen[k] ?? 0) + (sum[k] ?? 0)))])));
    }
    if (!description.trim() || description === autoDescription(items)) setDescription(autoDescription(next));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!description.trim()) {
      setError("Describe what you ate, or add a food.");
      return;
    }
    const dz: Record<string, number> = {};
    for (const [k, v] of Object.entries(dozen)) {
      const n = num(v);
      if (n && n > 0) dz[k] = n;
    }
    const m = (k: MacroKey) => (macros[k].trim() ? num(macros[k]) : undefined);
    const payload = {
      description: description.trim(),
      name: name ? name.toLowerCase() : undefined,
      eatenAt: fromLocalInput(when, tz),
      calories: m("calories") != null ? Math.round(m("calories")!) : undefined,
      proteinG: m("proteinG"),
      carbsG: m("carbsG"),
      fatG: m("fatG"),
      fiberG: m("fiberG"),
      items,
      dozen: dz,
    };
    const ok = await run(async () => {
      const saved = (await (meal ? callTool("update_meal", { id: meal.id, ...payload }) : callTool("log_meal", payload))) as { id?: string };
      // Keep this version as the usual's default (description, foods, macros and servings)
      if (usual && updateUsual) await callTool("save_usual", { id: usual.id, fromMealId: meal?.id ?? saved.id, label: usual.label });
      return saved;
    });
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <section aria-label="Foods" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="label-caps">Foods</h3>
          {!searching ? (
            <Button variant="secondary" size="sm" onClick={() => setSearching(true)}>
              <Plus className="size-4" aria-hidden />
              Add food
            </Button>
          ) : null}
        </div>
        {items.length ? (
          <ul className="flex flex-col divide-y divide-hairline rounded-md border-2 border-line bg-surface">
            {items.map((it, idx) => (
              <li key={`${it.name}-${idx}-${it.quantity ?? ""}`} className="flex items-center gap-2 py-2 pl-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">
                    {it.name}
                    {it.quantity && it.unit !== "g" ? <span className="font-medium text-ink-muted"> · {it.quantity} {it.unit ?? ""}</span> : null}
                  </span>
                  <span className="block truncate text-xs text-ink-muted">{macroLine(it)}</span>
                </span>
                {it.quantity && (it.unit ?? "g") === "g" ? (
                  <label className="flex shrink-0 items-center gap-1 text-sm font-medium">
                    <span className="sr-only">Grams of {it.name}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={5}
                      defaultValue={it.quantity}
                      onBlur={(e) => {
                        const g = Number(e.target.value);
                        if (g > 0 && g !== it.quantity) applyItems(items.map((x, i) => (i === idx ? scaleItem(x, g) : x)));
                      }}
                      className="h-10 w-16 rounded-md border-2 border-line bg-surface px-2 text-right tabular-nums"
                    />
                    g
                  </label>
                ) : null}
                <Button variant="ghost" size="icon" aria-label={`Remove ${it.name}`} onClick={() => applyItems(items.filter((_, i) => i !== idx))}>
                  <X className="size-5" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        ) : !searching ? (
          <p className="text-sm text-ink-muted">Pick foods from the database for exact macros, or just describe the meal below.</p>
        ) : null}
        {searching ? (
          <div className="rounded-md border-2 border-line bg-canvas p-3">
            <FoodSearch onAdd={(item) => applyItems([...items, item])} onClose={() => setSearching(false)} />
          </div>
        ) : null}
      </section>

      <Textarea
        label="What did you eat"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Oats with berries, flax and soy milk"
        rows={2}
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
        {MACROS.map((m) => (
          <Input
            key={m.key}
            label={m.label}
            inputMode={m.mode}
            value={macros[m.key]}
            onChange={(e) => {
              setTouched((t) => new Set(t).add(m.key));
              setMacros((v) => ({ ...v, [m.key]: e.target.value }));
            }}
          />
        ))}
      </div>
      <DozenFields
        values={dozen}
        onChange={(k, v) => {
          setTouched((t) => new Set(t).add("dozen"));
          setDozen((d) => ({ ...d, [k]: v }));
        }}
      />
      {usual ? (
        <label className="flex min-h-12 items-center gap-3 font-medium">
          <input type="checkbox" checked={updateUsual} onChange={(e) => setUpdateUsual(e.target.checked)} className="size-5 accent-[var(--color-nutrition)]" />
          Make this my usual {usual.label} from now on
        </label>
      ) : null}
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

      {meal && !usual ? (
        <div className="flex flex-col gap-3 border-t-2 border-hairline pt-4">
          {usualSaved ? (
            <p className="font-bold">Saved. It is now one tap away on Today and Food.</p>
          ) : usualLabel == null ? (
            <Button variant="secondary" onClick={() => setUsualLabel(meal.name ? meal.name[0].toUpperCase() + meal.name.slice(1) : description.slice(0, 24))}>
              <Star className="size-5" aria-hidden />
              Save as a usual
            </Button>
          ) : (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input label="Button name" value={usualLabel} onChange={(e) => setUsualLabel(e.target.value)} placeholder="Porridge" />
              </div>
              <Button
                loading={busy}
                disabled={!usualLabel.trim()}
                onClick={async () => {
                  if (await run(() => callTool("save_usual", { fromMealId: meal.id, label: usualLabel.trim() }))) setUsualSaved(true);
                }}
              >
                Save
              </Button>
            </div>
          )}
          {!usualSaved ? <p className="text-sm text-ink-muted">A usual logs this meal again with one tap, macros and servings included.</p> : null}
        </div>
      ) : null}
    </form>
  );
}

/** The same food at a new weight: macros and Daily Dozen servings scale with it. */
function scaleItem<T extends MealItem>(it: T, grams: number): T {
  const k = grams / (it.quantity || grams);
  const sc = (v: number | undefined) => (v == null ? undefined : r1(v * k));
  return {
    ...it,
    quantity: r1(grams),
    calories: it.calories == null ? undefined : Math.round(it.calories * k),
    proteinG: sc(it.proteinG),
    carbsG: sc(it.carbsG),
    fatG: sc(it.fatG),
    fiberG: sc(it.fiberG),
    dozen: it.dozen ? Object.fromEntries(Object.entries(it.dozen).map(([d, v]) => [d, Math.round(v * k * 100) / 100])) : it.dozen,
  };
}

/** "Rolled oats, blueberries, soy milk" from the picked foods. */
function autoDescription(items: MealItem[]) {
  return items.map((i) => i.name.replace(/\s*\(.*\)$/, "")).join(", ");
}
