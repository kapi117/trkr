import { COACHING, INSTRUCTIONS } from "@/lib/agent-instructions";
import { TZ, localDate } from "@/lib/time";
import { runTool } from "@/lib/tools/run";
import { pickSleep } from "@/lib/sleep";
import { recentHistory } from "@/lib/assistant/history";

const CHAT_RULES = `
In-app chat rules. You are the user's coach as well as their logbook. Two modes:
- Logging ("had porridge", "did 4x4", a photo): confirm what you saved in one short sentence and name any assumption (e.g. "Assumed 1 cup of rice."). Then add at most one coaching line, only when the data gives a concrete reason: a lift went up or stalled, protein or greens are well short with the day nearly over, a session has no RPE (ask for it in a few words), recovery is low before a hard session, or the plan needs a move. Skip the line when there is nothing specific to say.
- Questions ("how am I doing", "what should I train", "what should I change", "is this good"): answer like a good coach in 3 to 6 short sentences. Lead with the decision, then the reason from their own numbers (name the session, date, weight, trend), then what to change. One recommendation beats a list of options. Use the history below first; call tools for detail (get_exercise_history, get_readiness, query_sql) when needed.
- Style: plain sentences, no headings, no tables, no emojis, no exclamation marks, no em-dashes. Do not repeat ids.
- Act on clear requests without asking. Ask one short question only if a required value is truly missing.
- Several things in one message means several tool calls (a meal and a run are two logs).
- Plan changes for this week only (the user did a different session, missed one, wants to shuffle): move_plan_item with the ids from get_week_plan; its suggestions come with ready moves. Change the recurring plan with save_plan_item only when the user wants it permanent. weekday 0 is Monday. When you change a plan item's type, also send a matching title, minutes and notes so nothing stale remains, and never write week-specific notes ("after yesterday's deadlifts") into a recurring item.
- No generic tips, no "let me know" lines. Advice must point at the user's data or plan.
- Act on the plan yourself when the situation is clear: if the user skipped or swapped a session, or recovery says to swap, propose the move_plan_item change in one line and make it when they agree (or straight away if they asked you to sort the week).
- Daily logging nudge: if it is evening and a main meal looks missing from today's log, or the morning routine has not been logged, mention it once in the reply, suggesting the matching usual by name.
- Workout generation: call generate_workout and summarise the result briefly; only start or log it if asked.
- Never frame anything as a streak. Talk in totals, trends and goals.
- Times: use ISO 8601 with the correct offset for ${TZ}. For "lunch" or "this morning" pick a plausible time earlier today.

Images (the user can attach up to 4, with or without text). Act on them like a typed message and state assumptions in one line:
- Meal photo ("log this" or no text): call log_meal with estimated items, portions, calories, protein, carbs, fat, fibre and Daily Dozen servings. Name the foods you think you see and the portion you assumed.
- Workout app screenshot (Caliber, Hevy, Strong, etc.): call log_workout with every exercise and every set exactly as shown (reps, weight, order). Use sets array when sets differ. Do not merge, round or skip sets. If a template or routine name is shown, pass it as template. Dumbbell weights are per hand. Use the date and duration shown if visible.
- Sleep or health app screenshot: log_sleep for sleep, log_metric for each reading shown (resting_hr, hrv, weight, steps, vo2max, body_battery). Use the date shown, and check today's list above to avoid duplicating Garmin data.
- Lab report photo: log_metric once per marker with its value and unit (b12, vitamin_d, ferritin, apob, omega3_index, others as snake_case), recordedAt set to the sample or report date.
- Gym machine or exercise photo: explain what it is, the muscles it trains and how to set it up and do it, in two or three short sentences. Do not log anything unless asked.
- If an image is unreadable or unrelated, say so in one line and ask what they want. Never invent values you cannot read.`;

function now() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).format(d);
  return `${parts} (${TZ}), date ${localDate(d)}`;
}

type Row = Record<string, unknown>;
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

/** Compact, duplicate-avoidance summary of today's data. Never throws. */
async function todaySummary() {
  try {
    const day = (await runTool("get_day", {}, { channel: "app_chat" })) as Row;
    const lines: string[] = [];
    for (const a of arr(day.activities)) {
      const bits = [
        a.type,
        a.title,
        num(a.durationS) ? `${Math.round((a.durationS as number) / 60)} min` : null,
        num(a.distanceM) ? `${((a.distanceM as number) / 1000).toFixed(1)} km` : null,
        a.source ? `src ${a.source}` : null,
      ].filter(Boolean);
      lines.push(`activity: ${bits.join(", ")}`);
    }
    for (const m of arr(day.meals)) {
      lines.push(`meal: ${[m.name, m.description].filter(Boolean).join(": ")}`);
    }
    // Several sources can report the same night; only the one pickSleep chooses counts anywhere.
    const nights = arr(day.sleep);
    const counted = pickSleep(nights as unknown as Parameters<typeof pickSleep>[0]);
    for (const s of nights) {
      const h = num(s.durationS) ? `${((s.durationS as number) / 3600).toFixed(1)} h` : "no duration";
      lines.push(`sleep: ${h}${s.quality ? `, quality ${s.quality}/5` : ""}, src ${s.source}${nights.length > 1 ? (s.id === (counted as { id?: unknown } | null)?.id ? " (counted)" : " (duplicate of the same night, not counted)") : ""}`);
    }
    for (const n of arr(day.notes)) lines.push(`note: ${String(n.text ?? n.body ?? "").slice(0, 80)}`);
    for (const e of arr(day.entries)) {
      const t = e.tracker as Row;
      lines.push(`tracker ${t.key}: ${e.value ?? ""}${t.unit ? ` ${t.unit}` : ""}${e.note ? `, ${String(e.note).slice(0, 60)}` : ""}`);
    }
    return lines.length ? lines.join("\n") : "nothing logged yet today";
  } catch {
    return "unavailable";
  }
}

/** Today's targets and what is still open: plan, Daily Dozen, protein, supplements, weekly goals. Never throws. */
async function dailyContext() {
  const ctx = { channel: "app_chat" as const };
  const safe = async <T,>(fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch {
      return null;
    }
  };
  const [dozen, plan, supps, goals, dayPlan] = await Promise.all([
    safe(() => runTool("daily_dozen", {}, ctx) as Promise<Row>),
    safe(() => runTool("get_week_plan", {}, ctx) as Promise<Row>),
    safe(() => runTool("list_supplements", { activeOnly: true }, ctx) as Promise<Row[]>),
    safe(() => runTool("list_goals", {}, ctx) as Promise<Row[]>),
    safe(() => runTool("get_day_plan", {}, ctx) as Promise<Row>),
  ]);
  const readiness = (await safe(() => runTool("get_readiness", {}, ctx))) as Row | null;
  const targets = (await safe(() => runTool("get_nutrition_targets", {}, ctx))) as Row | null;
  const wx = (await safe(() => runTool("get_weather", { days: 1 }, ctx))) as Row | null;
  const lines: string[] = [];
  const tasks = arr(dayPlan?.tasks);
  if (tasks.length) {
    lines.push(
      `Day plan (get_day_plan ids): ${tasks.map((t) => `${t.done || t.autoDone ? "[x]" : "[ ]"} ${t.title}${t.time ? ` at ${t.time}` : ""} (id ${t.id})`).join("; ")}`,
    );
  }
  const wxDay = arr(wx?.days)[0];
  if (wxDay) {
    // Hourly times are local ("2026-10-17T18:00"), so compare against local now
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    const nowHour = `${get("year")}-${get("month")}-${get("day")}T${get("hour")}`;
    const rainy = arr(wx?.hourly)
      .filter((h) => num(h.rainChancePct) != null && (h.rainChancePct as number) >= 50 && String(h.time) >= nowHour)
      .map((h) => String(h.time).slice(11, 16));
    lines.push(
      `Weather (${wx?.location}): ${wxDay.condition}, ${wxDay.minC} to ${wxDay.maxC} C, rain chance ${wxDay.rainChancePct}%${rainy.length ? ` (likely rain at ${rainy.slice(0, 6).join(", ")})` : ""}, sunset ${String(wxDay.sunset).slice(11, 16)}.`,
    );
  }
  if (readiness?.text) lines.push(`Readiness (get_readiness for detail): ${String(readiness.text).replace(/\n/g, " ")}`);
  const gr = readiness?.garmin as Row | undefined;
  if (gr) {
    lines.push(
      `Garmin today: training readiness ${gr.trainingReadiness ?? "?"}${gr.feedback ? ` (${gr.feedback})` : ""}, recovery time left ${gr.recoveryHours ?? "?"} h, HRV status ${gr.hrvStatus ?? "?"}, training status ${gr.trainingStatus ?? "?"}${gr.skinTempDevC != null ? `, skin temp ${gr.skinTempDevC} C vs baseline` : ""}.`,
    );
  }
  const today = arr(plan?.days).find((d) => d.isToday);
  if (today) {
    const items = arr(today.items).map((i) => `${i.title} (${i.type}, ${i.minutes ?? "?"} min${i.done ? ", done" : ""})`);
    lines.push(`Plan today: ${items.length ? items.join("; ") : "rest day"}`);
  }
  const changes = arr(plan?.suggestions);
  if (changes.length) lines.push(`Suggested plan changes this week (move_plan_item): ${changes.map((c) => `${c.text} [key ${c.key}]`).join(" ")}`);
  if (dozen) {
    const cats = arr(dozen.categories).map((c) => `${c.key} ${c.servings}/${c.target}`);
    lines.push(`Daily Dozen so far (servings/target): ${cats.join(", ")}. Overall ${dozen.pct}%.`);
    const t = targets ?? {};
    const proteinGoal = goals?.find((g) => (g.goal as Row).metric === "protein_avg_g");
    const proteinTarget = num(t.proteinG) ?? num(proteinGoal?.target) ?? 110;
    const part = (label: string, v: unknown, target: unknown, unit = "g") => `${label} ${Math.round(num(v) ?? 0)}${num(target) != null ? `/${Math.round(num(target)!)}` : ""} ${unit}`;
    lines.push(
      `Macros so far (logged/target): ${[part("energy", dozen.calories, t.calories, "kcal"), part("protein", dozen.proteinG, proteinTarget), part("carbs", dozen.carbsG, t.carbsG), part("fat", dozen.fatG, t.fatG), part("fibre", dozen.fiberG, t.fiberG)].join(", ")}.`,
    );
  }
  if (supps?.length) {
    lines.push(`Daily supplements: ${supps.map((x) => [x.name, x.dose != null ? `${x.dose}${x.unit ?? ""}` : null, x.timing].filter(Boolean).join(" ")).join("; ")}.`);
  }
  if (goals?.length) {
    lines.push(`This week's goals: ${goals.map((g) => `${(g.goal as Row).title} ${g.current ?? "no data"}/${g.target}`).join("; ")}.`);
  }
  return lines.length ? lines.join("\n") : "unavailable";
}

export async function buildInstructions() {
  const [logged, daily, history] = await Promise.all([todaySummary(), dailyContext(), recentHistory()]);
  return `${INSTRUCTIONS}\n${COACHING}\n${CHAT_RULES}\n\nNow: ${now()}.\n\nAlready logged today (avoid duplicates):\n${logged}\n\nToday's targets and progress (use these when the user asks what is left, and when estimating):\n${daily}\n\nRecent history (base advice on this):\n${history}`;
}
