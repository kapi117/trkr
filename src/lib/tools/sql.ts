import { z } from "zod";
import { sql } from "drizzle-orm";
import { db, pg } from "@/db";
import { defineTool, ToolError } from "./registry";
import { TZ } from "@/lib/time";

// query_sql is exposed to agents over MCP, so writes must be impossible. Layers:
//  1. only a single SELECT/WITH statement is accepted (no semicolons except a trailing one)
//  2. a denylist for functions with side effects or file access, and the integrations table (encrypted tokens)
//  3. the query is wrapped in a subquery (data-modifying CTEs are illegal there)
//  4. it runs in a READ ONLY transaction with a 5s statement timeout
const MAX_ROWS = 500;

const DENY =
  /\b(pg_read_file|pg_read_binary_file|pg_ls_\w*|lo_\w+|dblink\w*|set_config|pg_advisory\w*|pg_notify|pg_terminate_backend|pg_cancel_backend|pg_sleep\w*|copy|integrations)\b/i;

export function sanitizeSelect(input: string) {
  let q = input.trim();
  if (q.endsWith(";")) q = q.slice(0, -1).trimEnd();
  if (!q) throw new ToolError("Empty query", 422);
  if (q.includes(";")) throw new ToolError("Only a single statement is allowed (no semicolons)", 422);
  if (!/^(select|with)\b/i.test(q) && !/^\(\s*(select|with)\b/i.test(q)) {
    throw new ToolError("Only SELECT or WITH ... SELECT queries are allowed", 422);
  }
  const bad = q.match(DENY);
  if (bad) throw new ToolError(`Not allowed in query_sql: ${bad[0]}`, 422);
  return q;
}

export const querySql = defineTool({
  name: "query_sql",
  description:
    "Run one read-only SQL SELECT (or WITH ... SELECT) against the trkr Postgres database. Use describe_schema first to see tables and columns. Single statement only; writes are impossible (read-only transaction, 5s timeout). Returns { rows, rowCount, truncated } with at most 500 rows, so aggregate in SQL. Timestamps are timestamptz (UTC); bucket by the user's local day with (col AT TIME ZONE '" +
    TZ +
    "')::date. Durations are in seconds (duration_s) and distances in metres (distance_m). Sleep.date is the wake-up date. The integrations table is not queryable.",
  readOnly: true,
  input: z.object({ query: z.string().min(1).max(20000).describe("A single SELECT or WITH ... SELECT statement") }),
  async run({ query }) {
    const q = sanitizeSelect(query);
    try {
      const rows = await pg.begin(async (tx) => {
        await tx`SET TRANSACTION READ ONLY`;
        await tx`SET LOCAL statement_timeout = '5s'`;
        // Newlines keep a trailing -- comment in the user's query from swallowing the wrapper.
        return tx.unsafe(`SELECT * FROM (\n${q}\n) AS _q LIMIT ${MAX_ROWS + 1}`);
      });
      const out = Array.from(rows as unknown as Record<string, unknown>[]);
      const truncated = out.length > MAX_ROWS;
      const kept = truncated ? out.slice(0, MAX_ROWS) : out;
      return { rows: kept, rowCount: kept.length, truncated };
    } catch (e) {
      if (e instanceof ToolError) throw e;
      throw new ToolError(`SQL error: ${e instanceof Error ? e.message : String(e)}`, 400);
    }
  },
});

const TABLE_NOTES: Record<string, string> = {
  activities:
    "Every session (strength, climb, run, ride, ...). started_at timestamptz, duration_s seconds, distance_m metres, is_commute for cycling to the office, status in_progress|completed.",
  sets: "Strength sets, one row per set, linked to activities (type strength) and exercises. weight_kg, reps, is_warmup.",
  exercises: "Exercise library with muscles, equipment, purpose and cues.",
  workout_templates: "Reusable workouts; items is jsonb [{exerciseId, sets, reps, ...}].",
  climbs: "Climbs logged in a climb activity: grade, grade_system, style, sent, flash, attempts.",
  meals:
    "Meals and snacks. eaten_at timestamptz. dozen jsonb = Daily Dozen servings by category. Rows named 'dozen' are quick-add taps. protein_g, calories are estimates.",
  sleep: "One row per night per source (date = wake-up date). duration_s seconds, quality 1-5 subjective. Garmin rows add stages, hrv, resting_hr.",
  metrics: "Generic time series by kind: weight, resting_hr, hrv, vo2max, body_battery, steps, blood markers (b12, vitamin_d, ...), mood/energy/focus 1-5.",
  supplements: "Supplement stack with dose, timing, reason, evidence and active flag.",
  goals: "Targets over a period computed from data. metric names are listed in the save_goal tool; filter is jsonb.",
  plan_items: "Weekly plan: planned sessions per weekday (0 = Monday).",
  journal: "Free-form notes with tags and mood/energy/focus 1-5.",
  ingest_log: "Every natural-language message and what it became.",
};

export const describeSchema = defineTool({
  name: "describe_schema",
  description:
    "Describe the database for writing query_sql queries: tables with a one-line meaning and their columns (name, type, nullable), plus enum values. Call this before query_sql if unsure about column names.",
  readOnly: true,
  input: z.object({}),
  async run() {
    const cols = await db.execute(sql`
      select c.table_name as "table", c.column_name as name, c.data_type as type, c.udt_name as udt,
             c.is_nullable = 'YES' as nullable
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.table_name <> 'integrations'
        and c.table_name not like '\\_\\_%' and c.table_name not like 'drizzle%'
      order by c.table_name, c.ordinal_position`);
    const enums = await db.execute(sql`
      select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder) as values
      from pg_type t join pg_enum e on e.enumtypid = t.oid
      join pg_namespace n on n.oid = t.typnamespace and n.nspname = 'public'
      group by t.typname`);
    const enumMap = new Map((enums as unknown as { name: string; values: string[] }[]).map((e) => [e.name, e.values]));
    const tables = new Map<string, { table: string; note: string; columns: Record<string, unknown>[] }>();
    for (const c of cols as unknown as { table: string; name: string; type: string; udt: string; nullable: boolean }[]) {
      const t = tables.get(c.table) ?? { table: c.table, note: TABLE_NOTES[c.table] ?? "", columns: [] };
      const isEnum = c.type === "USER-DEFINED" && enumMap.has(c.udt);
      t.columns.push({
        name: c.name,
        type: isEnum ? `enum(${enumMap.get(c.udt)!.join("|")})` : c.type === "ARRAY" ? `${c.udt.replace(/^_/, "")}[]` : c.type,
        nullable: c.nullable,
      });
      tables.set(c.table, t);
    }
    return {
      timezone: TZ,
      hint: `Timestamps are timestamptz in UTC. Local day: (col AT TIME ZONE '${TZ}')::date. Durations in seconds, distances in metres.`,
      tables: [...tables.values()],
    };
  },
});

export default [querySql, describeSchema];
