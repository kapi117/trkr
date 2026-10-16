// Client-safe helpers shared by the chat UI. No server imports here.

/** log_* tool -> the tool that deletes what it created, and where the id lives in the result. */
export const UNDO: Record<string, { tool: string; id: (out: Record<string, unknown>) => string | undefined }> = {
  log_activity: { tool: "delete_activity", id: (o) => str(o.id) },
  log_workout: { tool: "delete_activity", id: (o) => str(rec(o.activity)?.id) },
  log_climbing_session: { tool: "delete_activity", id: (o) => str(rec(o.activity)?.id) },
  log_meal: { tool: "delete_meal", id: (o) => str(o.id) },
  log_sleep: { tool: "delete_sleep", id: (o) => str(o.id) },
  log_metric: { tool: "delete_metric", id: (o) => str(o.id) },
  log_note: { tool: "delete_note", id: (o) => str(o.id) },
};

function str(v: unknown) {
  return typeof v === "string" ? v : undefined;
}
function rec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
}
function n(v: unknown) {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
const round = (v: number, d = 1) => String(Math.round(v * 10 ** d) / 10 ** d);

export type ReceiptKind = "strength" | "climb" | "run" | "ride" | "sleep" | "nutrition";

export type Receipt = {
  /** Past-tense line, e.g. "Logged: Ride 22 min, 7.5 km" */
  text: string;
  kind?: ReceiptKind;
  undo?: { tool: string; id: string };
};

const LABELS: Record<string, string> = {
  log_meal: "Meal",
  log_sleep: "Sleep",
  log_metric: "Metric",
  log_note: "Note",
  log_workout: "Workout",
  log_climbing_session: "Climbing",
  log_activity: "Activity",
  save_plan_item: "Plan",
  log_set: "Set",
  log_dozen_servings: "Servings",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Build a receipt for a finished tool call, or null if it is a read (reads render nothing). */
export function receiptFor(name: string, input: unknown, output: unknown): Receipt | null {
  const i = rec(input) ?? {};
  const o = rec(output) ?? {};
  if (str(o.error)) return null; // errors are shown separately
  const undoSpec = UNDO[name];
  const id = undoSpec ? undoSpec.id(o) : undefined;
  const undo = undoSpec && id ? { tool: undoSpec.tool, id } : undefined;

  if (name === "log_activity") {
    const type = str(o.type) ?? str(i.type) ?? "activity";
    const dur = n(o.durationS) != null ? Math.round((o.durationS as number) / 60) : n(i.durationMin);
    const dist = n(o.distanceM) != null ? (o.distanceM as number) / 1000 : n(i.distanceKm);
    const head = [cap(str(o.title) ?? type), dur != null ? `${round(dur, 0)} min` : null].filter(Boolean).join(" ");
    const tail = dist != null ? `, ${round(dist)} km` : "";
    const kind = type === "strength" ? "strength" : type === "climb" ? "climb" : type === "run" ? "run" : type === "ride" ? "ride" : undefined;
    return { text: `Logged: ${head}${tail}`, kind, undo };
  }
  if (name === "log_workout") {
    const summary = rec(o.summary);
    const sets = n(o.totalSets);
    const vol = n(summary?.totalVolumeKg);
    const exCount = Array.isArray(o.exercises) ? o.exercises.length : undefined;
    const bits = [exCount ? `${exCount} exercise${exCount > 1 ? "s" : ""}` : null, sets ? `${sets} sets` : null, vol ? `${Math.round(vol)} kg volume` : null].filter(Boolean);
    return { text: `Logged: Strength${bits.length ? ", " + bits.join(", ") : ""}`, kind: "strength", undo };
  }
  if (name === "log_climbing_session") {
    const t = rec(o.totals);
    const bits = [n(t?.climbs) != null ? `${t!.climbs} climbs` : null, n(t?.sends) != null ? `${t!.sends} sends` : null].filter(Boolean);
    return { text: `Logged: Climbing${bits.length ? ", " + bits.join(", ") : ""}`, kind: "climb", undo };
  }
  if (name === "log_meal") {
    const label = str(o.name) ?? str(i.name);
    const desc = str(o.description) ?? str(i.description) ?? "";
    const kcal = n(o.calories);
    const p = n(o.proteinG);
    const bits = [kcal ? `${Math.round(kcal)} kcal` : null, p ? `${Math.round(p)} g protein` : null].filter(Boolean);
    const head = label ? `${cap(label)}: ${desc}` : cap(desc);
    return { text: `Logged: ${head.length > 70 ? head.slice(0, 67) + "..." : head}${bits.length ? ", " + bits.join(", ") : ""}`, kind: "nutrition", undo };
  }
  if (name === "log_sleep") {
    const h = n(o.durationS) != null ? (o.durationS as number) / 3600 : n(i.durationHours);
    const q = n(o.quality) ?? n(i.quality);
    return { text: `Logged: Sleep${h != null ? " " + round(h) + " h" : ""}${q ? `, quality ${q}/5` : ""}`, kind: "sleep", undo };
  }
  if (name === "log_metric") {
    const metric = str(o.metric) ?? str(o.type) ?? str(i.metric) ?? str(i.type) ?? "Metric";
    const v = n(o.value) ?? n(i.value);
    const unit = str(o.unit) ?? str(i.unit) ?? "";
    return { text: `Logged: ${cap(metric.replace(/_/g, " "))}${v != null ? " " + v : ""}${unit ? " " + unit : ""}`, undo };
  }
  if (name === "log_note") {
    const t = str(o.text) ?? str(o.body) ?? str(i.text) ?? "";
    return { text: `Logged: Note${t ? ", " + (t.length > 50 ? t.slice(0, 47) + "..." : t) : ""}`, undo };
  }
  if (name === "log_dozen_servings") return { text: "Updated: Daily Dozen servings" };
  if (name === "save_plan_item") {
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const wd = n(o.weekday);
    const title = str(o.title) ?? "session";
    return { text: `Plan: ${wd != null && days[wd] ? days[wd] + " " : ""}${title}`, kind: undefined };
  }
  if (name === "update_meal" || name === "update_activity" || name === "update_set") return { text: "Updated" };
  if (name.startsWith("delete_")) return { text: "Deleted" };
  if (name === "start_workout" || name === "finish_workout" || name === "log_set") return { text: `${LABELS[name] ?? cap(name.replace(/_/g, " "))} saved` };
  if (name === "save_goal" || name === "save_supplement" || name === "create_exercise" || name === "save_workout_template") {
    return { text: `Saved: ${str(o.name) ?? str(o.title) ?? cap(name.split("_").slice(1).join(" "))}` };
  }
  return null;
}
