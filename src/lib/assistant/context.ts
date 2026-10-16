import { INSTRUCTIONS } from "@/lib/agent-instructions";
import { TZ, localDate } from "@/lib/time";
import { runTool } from "@/lib/tools/run";

const CHAT_RULES = `
In-app chat rules:
- Reply in one or two short plain sentences. No headings, no tables, no emojis, no exclamation marks, no em-dashes.
- After logging, confirm what you saved and name any assumption (e.g. "Assumed 1 cup of rice."). Do not repeat ids.
- Act on clear requests without asking. Ask one short question only if a required value is truly missing.
- Several things in one message means several tool calls (a meal and a run are two logs).
- To move or change a plan day, read get_week_plan first, then save_plan_item with the id. weekday 0 is Monday. When you change a plan item's type, also send a matching title, minutes and notes so nothing stale remains.
- Do not offer follow-ups, tips or "let me know" lines unless asked.
- Workout generation: call generate_workout and summarise the result briefly; only start or log it if asked.
- Never frame anything as a streak. Talk in totals, trends and goals.
- Times: use ISO 8601 with the correct offset for ${TZ}. For "lunch" or "this morning" pick a plausible time earlier today.`;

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
    for (const s of arr(day.sleep)) {
      const h = num(s.durationS) ? `${((s.durationS as number) / 3600).toFixed(1)} h` : "no duration";
      lines.push(`sleep: ${h}${s.quality ? `, quality ${s.quality}/5` : ""}, src ${s.source}`);
    }
    for (const n of arr(day.notes)) lines.push(`note: ${String(n.text ?? n.body ?? "").slice(0, 80)}`);
    return lines.length ? lines.join("\n") : "nothing logged yet today";
  } catch {
    return "unavailable";
  }
}

export async function buildInstructions() {
  return `${INSTRUCTIONS}\n${CHAT_RULES}\n\nNow: ${now()}.\n\nAlready logged today (avoid duplicates):\n${await todaySummary()}`;
}
