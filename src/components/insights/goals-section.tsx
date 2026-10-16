"use client";

import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Card, EmptyState, Input, Meter, SegmentedControl, Textarea, toActivityKind } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DeleteButton, FormError, FormSheet, SelectField } from "@/components/log/fields";
import { capitalize, num } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import { goalDisplay } from "@/components/today/today-view";
import { ACTIVITY_TYPES, type Goal, type GoalProgress } from "@/components/today/types";

export type MetricOption = { value: string; unit: string; help: string };

const METRIC_LABEL: Record<string, string> = {
  activity_minutes: "Activity minutes",
  activity_count: "Sessions",
  distance_km: "Distance",
  zone2_minutes: "Zone 2 minutes (approximate)",
  sleep_avg_hours: "Average sleep",
  dozen_avg_pct: "Daily Dozen average",
  protein_avg_g: "Average protein",
  metric_latest: "Latest measurement",
};
const USES_TYPE = ["activity_minutes", "activity_count", "distance_km"];

export function GoalsSection({ initial, metrics }: { initial: GoalProgress[]; metrics: MetricOption[] }) {
  const [goals, setGoals] = useState(initial);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    try {
      setGoals(await callTool<GoalProgress[]>("list_goals", {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not refresh goals.");
    }
  }

  return (
    <section aria-labelledby="goals-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="goals-h" className="font-display text-2xl font-extrabold tracking-tight">
          Goals
        </h2>
        <Button
          variant="secondary"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-5" aria-hidden />
          Goal
        </Button>
      </div>
      <p className="mt-1 text-ink-muted">Progress in the current period. Targets are yours to change.</p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}
      {goals.length === 0 ? (
        <EmptyState className="mt-4" title="No goals yet" description="A goal is a target for a week, like 180 minutes of zone 2. Add one to see it here and on Today." />
      ) : (
        <Card className="mt-4 divide-y divide-hairline py-1">
          {goals.map((g) => (
            <div key={g.goal.id} className="flex items-center gap-3 py-4">
              <Meter
                className="min-w-0 flex-1"
                label={g.goal.title}
                value={g.current ?? 0}
                max={g.target}
                display={goalDisplay(g)}
                kind={toActivityKind(g.goal.filter?.type)}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Edit goal ${g.goal.title}`}
                onClick={() => {
                  setEditing(g.goal);
                  setOpen(true);
                }}
              >
                <Pencil className="size-5" aria-hidden />
              </Button>
            </div>
          ))}
        </Card>
      )}
      <FormSheet open={open} onClose={() => setOpen(false)} title={editing ? "Edit goal" : "Add goal"}>
        <GoalForm
          goal={editing ?? undefined}
          metrics={metrics}
          onDone={() => {
            setOpen(false);
            void reload();
          }}
        />
      </FormSheet>
    </section>
  );
}

function GoalForm({ goal, metrics, onDone }: { goal?: Goal; metrics: MetricOption[]; onDone: () => void }) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [metric, setMetric] = useState(goal?.metric ?? "activity_minutes");
  const [target, setTarget] = useState(goal ? String(goal.target) : "");
  const [period, setPeriod] = useState<"day" | "week" | "month">(goal?.period ?? "week");
  const [direction, setDirection] = useState<"at_least" | "at_most">(goal?.direction ?? "at_least");
  const [type, setType] = useState(goal?.filter?.type ?? "");
  const [kind, setKind] = useState(goal?.filter?.kind ?? "");
  const [why, setWhy] = useState(goal?.why ?? "");
  const { busy, error, run, setError } = useAsync();
  const option = metrics.find((m) => m.value === metric);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = num(target);
    if (!title.trim() || t == null) {
      setError("Give the goal a title and a numeric target.");
      return;
    }
    if (metric === "metric_latest" && !kind.trim()) {
      setError("Latest measurement needs a kind, for example weight.");
      return;
    }
    const filter: Record<string, string> = {};
    if (USES_TYPE.includes(metric) && type) filter.type = type;
    if (metric === "metric_latest") filter.kind = kind.trim().toLowerCase();
    const ok = await run(() =>
      callTool("save_goal", {
        id: goal?.id,
        title: title.trim(),
        metric,
        target: t,
        period,
        direction,
        filter,
        why: why.trim() || undefined,
      }),
    );
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Run twice a week" required />
      <SelectField
        label="Measure"
        value={metric}
        onChange={setMetric}
        options={metrics.map((m) => ({ value: m.value, label: METRIC_LABEL[m.value] ?? m.value }))}
        hint={option?.help}
      />
      {USES_TYPE.includes(metric) ? (
        <SelectField
          label="Activity type"
          value={type}
          onChange={setType}
          options={[{ value: "", label: "Any activity" }, ...ACTIVITY_TYPES.map((t) => ({ value: t, label: capitalize(t) }))]}
        />
      ) : null}
      {metric === "metric_latest" ? (
        <Input label="Metric kind" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="weight" autoCapitalize="none" />
      ) : null}
      <Input
        label={`Target${option?.unit ? ` (${option.unit})` : ""}`}
        inputMode="decimal"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        required
      />
      <div className="flex flex-col gap-2">
        <p className="label-caps">Period</p>
        <SegmentedControl
          aria-label="Period"
          value={period}
          onChange={setPeriod}
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
          ]}
        />
      </div>
      <div className="flex flex-col gap-2">
        <p className="label-caps">Direction</p>
        <SegmentedControl
          aria-label="Direction"
          value={direction}
          onChange={setDirection}
          options={[
            { value: "at_least", label: "Reach at least" },
            { value: "at_most", label: "Stay under" },
          ]}
        />
      </div>
      <Textarea label="Why it matters" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="submit" size="lg" loading={busy}>
          Save goal
        </Button>
        {goal ? (
          <DeleteButton
            busy={busy}
            label="Remove goal"
            onConfirm={async () => {
              if (await run(() => callTool("delete_goal", { id: goal.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}
