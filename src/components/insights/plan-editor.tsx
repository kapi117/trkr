"use client";

import { Check, Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ACTIVITY, Button, Card, Input, Textarea, toActivityKind } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DeleteButton, FormError, FormSheet, KindMark, SelectField } from "@/components/log/fields";
import { capitalize, num, weekdayName } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import { ACTIVITY_TYPES, type PlanItem, type WeekPlan } from "@/components/today/types";

const weekdayOptions = Array.from({ length: 7 }, (_, i) => ({ value: String(i), label: weekdayName(i) }));

export function PlanEditor({ initial }: { initial: WeekPlan }) {
  const [plan, setPlan] = useState(initial);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PlanItem | null>(null);
  const [weekday, setWeekday] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    try {
      setPlan(await callTool<WeekPlan>("get_week_plan", {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not refresh the plan.");
    }
  }

  function openAdd(day: number) {
    setEditing(null);
    setWeekday(day);
    setOpen(true);
  }

  return (
    <section aria-labelledby="plan-h">
      <h2 id="plan-h" className="font-display text-2xl font-extrabold tracking-tight">
        Weekly plan
      </h2>
      <p className="mt-1 text-ink-muted">A default to flex around work and recovery, not a rule. Done means a matching session happened this week; moves from Today apply to this week only.</p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}
      <Card className="mt-4 divide-y divide-hairline py-1">
        {plan.days.map((d) => (
          <div key={d.weekday} className="flex flex-col gap-1 py-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-lg font-bold">
                {weekdayName(d.weekday)}
                {d.isToday ? <span className="ml-2 text-sm font-bold text-ink-muted">Today</span> : null}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => openAdd(d.weekday)} aria-label={`Add session on ${weekdayName(d.weekday)}`}>
                <Plus className="size-4" aria-hidden />
                Add
              </Button>
            </div>
            {d.items.length === 0 ? (
              <p className="text-sm text-ink-muted">Rest.</p>
            ) : (
              d.items.map((it) => {
                const kind = toActivityKind(it.type);
                return (
                  <div key={it.id} className="flex min-h-12 items-center gap-3">
                    <KindMark kind={kind} fallback="activity" className="size-8" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{it.title}</p>
                      <p className="text-sm text-ink-muted">
                        {kind ? ACTIVITY[kind].label : capitalize(it.type)}
                        {it.minutes ? ` · ${it.minutes} min` : ""}
                        {it.movedFrom != null ? ` · Moved from ${weekdayName(it.movedFrom)}, this week only` : ""}
                      </p>
                    </div>
                    {it.done ? (
                      <span className="inline-flex items-center gap-1 text-sm font-bold">
                        <Check className="size-4" aria-hidden />
                        {it.doneOn ? `Done ${weekdayName((new Date(`${it.doneOn}T12:00:00Z`).getUTCDay() + 6) % 7)}` : "Done"}
                      </span>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${it.title}`}
                      onClick={() => {
                        setEditing(it);
                        // Editing changes the recurring plan, so start from the usual day, not this week's move
                        setWeekday(it.movedFrom ?? it.weekday);
                        setOpen(true);
                      }}
                    >
                      <Pencil className="size-5" aria-hidden />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        ))}
      </Card>
      <FormSheet open={open} onClose={() => setOpen(false)} title={editing ? "Edit session" : "Add session"}>
        <PlanForm
          item={editing ?? undefined}
          weekday={weekday}
          onDone={() => {
            setOpen(false);
            void reload();
          }}
        />
      </FormSheet>
    </section>
  );
}

function PlanForm({ item, weekday: initialDay, onDone }: { item?: PlanItem; weekday: number; onDone: () => void }) {
  const [weekday, setWeekday] = useState(String(item?.movedFrom ?? item?.weekday ?? initialDay));
  const [type, setType] = useState<string>(item?.type ?? "strength");
  const [title, setTitle] = useState(item?.title ?? "");
  const [minutes, setMinutes] = useState(item?.minutes ? String(item.minutes) : "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const { busy, error, run, setError } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Give the session a title.");
      return;
    }
    const mins = num(minutes);
    const ok = await run(() =>
      callTool("save_plan_item", {
        id: item?.id,
        weekday: Number(weekday),
        type,
        title: title.trim(),
        minutes: mins ? Math.round(mins) : undefined,
        notes: notes.trim() || undefined,
      }),
    );
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <SelectField label="Day" value={weekday} onChange={setWeekday} options={weekdayOptions} />
      <SelectField label="Type" value={type} onChange={setType} options={ACTIVITY_TYPES.map((t) => ({ value: t, label: capitalize(t) }))} />
      <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Strength A: lower and push" required />
      <Input label="Minutes" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="submit" size="lg" loading={busy}>
          Save session
        </Button>
        {item ? (
          <DeleteButton
            busy={busy}
            onConfirm={async () => {
              if (await run(() => callTool("delete_plan_item", { id: item.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}
