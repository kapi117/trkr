"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button, Card, Chip, EmptyState, Input, PageHeader, Stat } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { FormSheet, KindMark } from "@/components/log/fields";
import { formatDayLabel, formatShortDate, formatTime, shiftDay } from "@/components/log/format";
import type { DozenDay, Meal } from "@/components/today/types";
import { DozenGrid } from "./dozen-grid";
import { MacroCard, macroLine, type NutritionTargets } from "./macros";
import { MealForm } from "./meal-form";
import { UsualsRow, type Usual } from "./usuals";
import { useDozenTaps } from "./use-dozen";

export type WeekDozen = {
  weekStart: string;
  dozen: { avgPct: number | null; daysLogged: number };
  protein: { avgG: number | null; daysLogged: number };
  previous: { dozen: { avgPct: number | null } };
  change: { dozenAvgPct: number | null };
};

const realMeals = (rows: Meal[]) => rows.filter((m) => m.name !== "dozen").sort((a, b) => (a.eatenAt < b.eatenAt ? -1 : 1));

export function FoodView({
  today,
  tz,
  initialDozen,
  initialMeals,
  initialWeek,
  targets,
  initialUsuals,
}: {
  today: string;
  tz: string;
  initialDozen: DozenDay;
  initialMeals: Meal[];
  initialWeek: WeekDozen;
  targets: NutritionTargets;
  initialUsuals: Usual[];
}) {
  const [date, setDate] = useState(today);
  const [dozen, setDozen] = useState(initialDozen);
  const [meals, setMeals] = useState(() => realMeals(initialMeals));
  const [week, setWeek] = useState(initialWeek);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Meal | null>(null);
  const seq = useRef(0);

  const loadWeek = useCallback(async (d: string) => {
    try {
      setWeek(await callTool<WeekDozen>("get_week_summary", { weekStart: d }));
    } catch {
      /* the week line is secondary, keep the previous value */
    }
  }, []);

  const loadDay = useCallback(
    async (d: string) => {
      const mine = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const [dz, ml] = await Promise.all([
          callTool<DozenDay>("daily_dozen", { date: d }),
          callTool<Meal[]>("list_meals", { date: d, limit: 200 }),
        ]);
        if (mine !== seq.current) return;
        setDozen(dz);
        setMeals(realMeals(ml));
        void loadWeek(d);
      } catch (e) {
        if (mine === seq.current) setError(e instanceof Error ? e.message : "Could not load this day.");
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [loadWeek],
  );

  function go(d: string) {
    if (!d) return;
    setDate(d);
    void loadDay(d);
  }

  const { adjust, error: tapError } = useDozenTaps(date, setDozen, () => void loadWeek(date));

  return (
    <>
      <PageHeader
        title="Food"
        description="Macros, Daily Dozen servings and meals."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-5" aria-hidden />
            Meal
          </Button>
        }
      />

      <div className="flex items-end gap-2">
        <Button variant="secondary" size="icon" aria-label="Previous day" onClick={() => go(shiftDay(date, -1))}>
          <ChevronLeft className="size-6" aria-hidden />
        </Button>
        <div className="min-w-0 flex-1">
          <Input label="Day" hideLabel type="date" value={date} max={today} onChange={(e) => go(e.target.value)} />
        </div>
        <Button variant="secondary" size="icon" aria-label="Next day" disabled={date >= today} onClick={() => go(shiftDay(date, 1))}>
          <ChevronRight className="size-6" aria-hidden />
        </Button>
      </div>
      <p className="mt-2 flex items-center gap-3 text-ink-muted">
        <span className="font-bold text-ink">{formatDayLabel(date, today)}</span>
        {formatDayLabel(date, today) !== formatShortDate(date) ? <span>{formatShortDate(date)}</span> : null}
        {date !== today ? (
          <button type="button" onClick={() => go(today)} className="min-h-10 font-bold text-ink underline underline-offset-4">
            Back to today
          </button>
        ) : null}
      </p>

      {error ? (
        <p role="alert" className="mt-4 font-medium text-danger">
          {error}
        </p>
      ) : null}

      <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={loading}>
        <MacroCard day={dozen} targets={targets} className="mt-6" />
        {date === today ? <UsualsRow initial={initialUsuals} tz={tz} onLogged={() => void loadDay(date)} className="mt-6" /> : null}

        <section className="mt-6" aria-labelledby="dozen-h">
          <Card className="grid grid-cols-2 gap-4">
            <Stat label="Daily Dozen" kind="nutrition" value={dozen.pct} unit="%" />
            <Stat label="Servings" value={Math.round(dozen.totalServings * 10) / 10} />
          </Card>
          <WeekLine week={week} />
          <h2 id="dozen-h" className="mt-8 font-display text-xl font-extrabold tracking-tight">
            Servings
          </h2>
          {tapError ? (
            <p role="alert" className="mt-2 font-medium text-danger">
              {tapError}
            </p>
          ) : null}
          <DozenGrid categories={dozen.categories} activityMinutes={dozen.activityMinutes} onAdjust={adjust} />
        </section>

        <section className="mt-8" aria-labelledby="meals-h">
          <h2 id="meals-h" className="font-display text-xl font-extrabold tracking-tight">
            Meals
          </h2>
          {meals.length === 0 ? (
            <EmptyState
              className="mt-3"
              kind="nutrition"
              title="No meals logged"
              description="Tell the assistant what you ate and it fills in macros and servings, or add a meal here from the food database."
              action={
                <Button variant="secondary" onClick={() => setFormOpen(true)}>
                  <Plus className="size-5" aria-hidden />
                  Add meal
                </Button>
              }
            />
          ) : (
            <ul className="mt-2 divide-y divide-hairline border-t-2 border-line">
              {meals.map((m) => {
                const bits = [macroLine(m)].filter(Boolean);
                const servings = Object.entries(m.dozen)
                  .map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`)
                  .join(", ");
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(m);
                        setFormOpen(true);
                      }}
                      className="flex min-h-16 w-full items-center gap-3 py-3 text-left transition-colors duration-150 hover:bg-sunken active:bg-sunken"
                    >
                      <KindMark kind="nutrition" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-ink-muted">
                          {m.name ? m.name[0].toUpperCase() + m.name.slice(1) : "Meal"} · {formatTime(m.eatenAt, tz)}
                        </span>
                        <span className="block font-medium">{m.description}</span>
                        {bits.length || servings ? (
                          <span className="block text-sm text-ink-muted">{[...bits, servings].filter(Boolean).join(" · ")}</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <FormSheet open={formOpen} onClose={() => setFormOpen(false)} title={editing ? "Edit meal" : "Add meal"}>
        <MealForm
          meal={editing ?? undefined}
          tz={tz}
          date={date}
          today={today}
          onDone={() => {
            setFormOpen(false);
            void loadDay(date);
          }}
        />
      </FormSheet>
    </>
  );
}

function WeekLine({ week }: { week: WeekDozen }) {
  const avg = week.dozen.avgPct;
  const prev = week.previous.dozen.avgPct;
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-2 text-ink-muted">
      <Chip>Week of {formatShortDate(week.weekStart)}</Chip>
      {avg == null ? (
        <span>No food logged yet this week.</span>
      ) : (
        <span>
          Average <strong className="text-ink">{avg}%</strong> over {week.dozen.daysLogged} day
          {week.dozen.daysLogged === 1 ? "" : "s"} logged
          {prev != null ? `, last week ${prev}%` : ""}.
        </span>
      )}
    </p>
  );
}

