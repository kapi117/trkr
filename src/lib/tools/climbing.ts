import { z } from "zod";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, ToolError } from "./registry";
import { addDays, localDate, parseWhen, startOfLocalDay } from "@/lib/time";

// ---------- Grades ----------

type System = "V" | "font" | "french" | "yds";

// Font bouldering grades in order, with the V-scale equivalent used for ranking
const FONT: [string, number][] = [
  ["3", -1], ["4", 0], ["4+", 0.5], ["5", 1], ["5+", 2], ["6A", 3], ["6A+", 3.5], ["6B", 4], ["6B+", 4.5],
  ["6C", 5], ["6C+", 5.5], ["7A", 6], ["7A+", 7], ["7B", 8], ["7B+", 8.5], ["7C", 9], ["7C+", 10],
  ["8A", 11], ["8A+", 12], ["8B", 13], ["8B+", 14], ["8C", 15], ["8C+", 16], ["9A", 17],
];

// French sport grades in order; rank is the index
const FRENCH = [
  "4a", "4b", "4c", "5a", "5b", "5c", "6a", "6a+", "6b", "6b+", "6c", "6c+", "7a", "7a+", "7b", "7b+",
  "7c", "7c+", "8a", "8a+", "8b", "8b+", "8c", "8c+", "9a", "9a+", "9b", "9b+", "9c",
];

// YDS mapped to the French grade it roughly equals
const YDS: Record<string, string> = {
  "5.5": "4b", "5.6": "4c", "5.7": "5a", "5.8": "5b", "5.9": "5c", "5.10a": "6a", "5.10b": "6a+",
  "5.10c": "6b", "5.10d": "6b+", "5.11a": "6c", "5.11b": "6c+", "5.11c": "7a", "5.11d": "7a+",
  "5.12a": "7b", "5.12b": "7b+", "5.12c": "7c", "5.12d": "7c+", "5.13a": "8a", "5.13b": "8a+",
  "5.13c": "8b", "5.13d": "8b+", "5.14a": "8c", "5.14b": "8c+", "5.14c": "9a", "5.14d": "9a+",
  "5.15a": "9b", "5.15b": "9b+", "5.15c": "9c",
};

const isBoulderSystem = (s: string) => s === "V" || s === "font";

/** Work out the grade system from the grade text, falling back to the style. */
function detectSystem(grade: string, style?: string): System {
  const g = grade.trim();
  if (/^V(B|\d{1,2})/i.test(g)) return "V";
  if (/^5\.\d{1,2}[a-d]?$/i.test(g)) return "yds";
  if (/^[3-9][abc]\+?$/i.test(g)) return style === "lead" || style === "top_rope" ? "french" : "font";
  if (/^[3-9]\+?$/.test(g)) return "font";
  return "V";
}

/** Canonical spelling: V4, 6B+ (font), 7a (french), 5.10a (yds). Throws on unknown grades. */
function normalizeGrade(grade: string, system: System) {
  const g = grade.trim();
  if (system === "V") {
    const m = /^V(B|\d{1,2})([+-]?)(?:-(\d{1,2}))?$/i.exec(g);
    if (!m) throw new ToolError(`Unrecognised V grade: ${grade} (expected e.g. V0, V4, V4+)`, 422);
    return `V${m[1].toUpperCase()}${m[2]}${m[3] ? "-" + m[3] : ""}`;
  }
  if (system === "font") {
    const up = g.toUpperCase();
    if (!FONT.some(([k]) => k === up)) throw new ToolError(`Unrecognised Font grade: ${grade} (expected e.g. 6A, 6B+, 7A)`, 422);
    return up;
  }
  if (system === "french") {
    const low = g.toLowerCase();
    if (!FRENCH.includes(low)) throw new ToolError(`Unrecognised French grade: ${grade} (expected e.g. 6a+, 7b)`, 422);
    return low;
  }
  const low = g.toLowerCase();
  if (!YDS[low]) throw new ToolError(`Unrecognised YDS grade: ${grade} (expected e.g. 5.10a, 5.12c)`, 422);
  return low;
}

/**
 * Numeric difficulty for ordering. Boulder grades (V, Font) share one scale (V-equivalent)
 * and roped grades (French, YDS) share another (index in the French list).
 */
function gradeRank(grade: string, system: string): number {
  if (system === "V") {
    const m = /^V(B|\d{1,2})([+-]?)(?:-(\d{1,2}))?$/i.exec(grade);
    if (!m) return -99;
    const base = m[1].toUpperCase() === "B" ? -1 : Number(m[1]);
    // "V3-4" sits between V3 and V4
    return base + (m[3] ? 0.5 : m[2] === "+" ? 0.3 : m[2] === "-" ? -0.3 : 0);
  }
  if (system === "font") return FONT.find(([k]) => k === grade.toUpperCase())?.[1] ?? -99;
  if (system === "french") return FRENCH.indexOf(grade.toLowerCase());
  return FRENCH.indexOf(YDS[grade.toLowerCase()] ?? "");
}

type Row = typeof schema.climbs.$inferSelect;

const hardestSend = (rows: Row[]) => {
  const sends = rows.filter((c) => c.sent);
  const top = sends.sort((a, b) => gradeRank(b.grade, b.gradeSystem) - gradeRank(a.grade, a.gradeSystem))[0];
  return top ? { grade: top.grade, system: top.gradeSystem, flash: top.flash } : null;
};

// ---------- Logging ----------

const styleEnum = z.enum(["boulder", "lead", "top_rope", "board"]);

const climbInput = z.object({
  grade: z.string().min(1).describe("Grade as climbed: V4, 6B+, 7a, 5.10a. The system is detected from the text."),
  gradeSystem: z.enum(["V", "font", "french", "yds"]).optional().describe("Override detection. V and font are for boulders, french and yds for roped climbs."),
  style: styleEnum.optional().describe("boulder (default), lead, top_rope or board (moon/kilter/spray wall)"),
  attempts: z.number().int().min(1).max(200).optional().describe("Number of tries on this climb"),
  sent: z.boolean().optional().describe("Completed the climb without falling or resting. Default true unless attempts say otherwise."),
  flash: z.boolean().optional().describe("Sent on the first try with no prior beta. Implies sent."),
  count: z.number().int().min(1).max(50).default(1).describe("Log this many identical climbs, e.g. 'two V4s' is count 2"),
  notes: z.string().optional(),
});

export const logClimbingSession = defineTool({
  name: "log_climbing_session",
  description:
    "Log a bouldering or climbing session with individual climbs. Example: 'bouldered 90 min, sent two V4s, flashed a V3, failed a V5' becomes durationMin 90 and climbs [{grade:'V4',count:2},{grade:'V3',flash:true},{grade:'V5',sent:false,attempts:4}]. Climbs default to sent=true. Use sent=false for projects that were tried but not completed. V-scale and Font are boulder grades; French and YDS are roped.",
  input: z.object({
    climbs: z.array(climbInput).default([]),
    durationMin: z.number().positive().optional().describe("Session length in minutes"),
    startedAt: isoDateTime.optional().describe("When it started; defaults to now minus durationMin"),
    title: z.string().optional(),
    notes: z.string().optional(),
    rpe: z.number().min(1).max(10).optional().describe("Session effort 1-10"),
    avgHr: z.number().int().optional(),
    maxHr: z.number().int().optional(),
    calories: z.number().int().optional(),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const durationS = i.durationMin ? Math.round(i.durationMin * 60) : null;
    const startedAt = i.startedAt
      ? parseWhen(i.startedAt)
      : new Date(Date.now() - (durationS ?? 0) * 1000);

    const rows: Omit<typeof schema.climbs.$inferInsert, "activityId">[] = [];
    for (const c of i.climbs) {
      const style = c.style ?? "boulder";
      const system = c.gradeSystem ?? detectSystem(c.grade, style);
      const grade = normalizeGrade(c.grade, system);
      const flash = c.flash ?? false;
      const sent = flash ? true : (c.sent ?? true);
      for (let n = 0; n < c.count; n++) {
        rows.push({
          grade,
          gradeSystem: system,
          style,
          attempts: c.attempts ?? (flash ? 1 : null),
          sent,
          flash,
          notes: c.notes,
        });
      }
    }

    const roped = rows.some((r) => r.style === "lead" || r.style === "top_rope");
    const result = await db.transaction(async (tx) => {
      const [activity] = await tx
        .insert(schema.activities)
        .values({
          type: "climb",
          title: i.title ?? (roped ? "Climbing" : "Bouldering"),
          startedAt,
          endedAt: durationS ? new Date(startedAt.getTime() + durationS * 1000) : null,
          durationS,
          avgHr: i.avgHr,
          maxHr: i.maxHr,
          calories: i.calories,
          rpe: i.rpe,
          notes: i.notes,
          status: "completed",
          source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
        })
        .returning();
      const climbs = rows.length
        ? await tx
            .insert(schema.climbs)
            .values(rows.map((r) => ({ ...r, activityId: activity.id })))
            .returning()
        : [];
      return { activity, climbs };
    });

    const sends = result.climbs.filter((c) => c.sent);
    return {
      activity: { ...result.activity, raw: undefined },
      climbs: result.climbs,
      totals: {
        climbs: result.climbs.length,
        sends: sends.length,
        flashes: result.climbs.filter((c) => c.flash).length,
        hardestSend: {
          boulder: hardestSend(result.climbs.filter((c) => isBoulderSystem(c.gradeSystem))),
          roped: hardestSend(result.climbs.filter((c) => !isBoulderSystem(c.gradeSystem))),
        },
      },
    };
  },
});

// ---------- Summary ----------

function gradeCounts(rows: Row[]) {
  const map = new Map<string, { grade: string; system: string; logged: number; sends: number; flashes: number }>();
  for (const c of rows) {
    const key = `${c.gradeSystem}:${c.grade}`;
    const g = map.get(key) ?? { grade: c.grade, system: c.gradeSystem, logged: 0, sends: 0, flashes: 0 };
    g.logged++;
    if (c.sent) g.sends++;
    if (c.flash) g.flashes++;
    map.set(key, g);
  }
  // Hardest first, like a pyramid
  return [...map.values()].sort((a, b) => gradeRank(b.grade, b.system) - gradeRank(a.grade, a.system));
}

export const climbingSummary = defineTool({
  name: "climbing_summary",
  description:
    "Summarise climbing over a local date range [from, to): number of sessions, total time, climbs logged, sends and flashes by grade, hardest send, and a grade pyramid (sends per grade, hardest first). Boulder grades (V, Font) and roped grades (French, YDS) are kept apart. Defaults to the last 30 days.",
  readOnly: true,
  input: z.object({
    from: isoDate.optional().describe("Inclusive start date, default 29 days ago"),
    to: isoDate.optional().describe("Exclusive end date, default tomorrow"),
  }),
  async run(i) {
    const today = localDate();
    const from = i.from ?? addDays(today, -29);
    const to = i.to ?? addDays(today, 1);
    const sessions = await db
      .select()
      .from(schema.activities)
      .where(
        and(
          eq(schema.activities.type, "climb"),
          gte(schema.activities.startedAt, startOfLocalDay(from)),
          lt(schema.activities.startedAt, startOfLocalDay(to)),
        ),
      )
      .orderBy(asc(schema.activities.startedAt));

    const climbs = sessions.length
      ? await db
          .select()
          .from(schema.climbs)
          .where(inArray(schema.climbs.activityId, sessions.map((s) => s.id)))
          .orderBy(asc(schema.climbs.createdAt))
      : [];

    const boulders = climbs.filter((c) => isBoulderSystem(c.gradeSystem));
    const roped = climbs.filter((c) => !isBoulderSystem(c.gradeSystem));
    const pyramid = (rows: Row[]) =>
      gradeCounts(rows)
        .filter((g) => g.sends > 0)
        .map((g) => ({ grade: g.grade, system: g.system, sends: g.sends }));

    return {
      range: { from, to },
      sessions: sessions.length,
      totalMinutes: Math.round(sessions.reduce((a, s) => a + (s.durationS ?? 0), 0) / 60),
      climbsLogged: climbs.length,
      sends: climbs.filter((c) => c.sent).length,
      flashes: climbs.filter((c) => c.flash).length,
      hardestSend: { boulder: hardestSend(boulders), roped: hardestSend(roped) },
      byGrade: { boulder: gradeCounts(boulders), roped: gradeCounts(roped) },
      pyramid: { boulder: pyramid(boulders), roped: pyramid(roped) },
      sessionList: sessions.map((s) => {
        const mine = climbs.filter((c) => c.activityId === s.id);
        return {
          activityId: s.id,
          date: localDate(s.startedAt),
          minutes: s.durationS ? Math.round(s.durationS / 60) : null,
          climbs: mine.length,
          sends: mine.filter((c) => c.sent).length,
          hardestSend: hardestSend(mine),
        };
      }),
    };
  },
});

export default [logClimbingSession, climbingSummary];
