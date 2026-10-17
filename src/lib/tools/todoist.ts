import { z } from "zod";
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, ToolError } from "./registry";
import { localDate } from "@/lib/time";
import {
  dueDay,
  dueFields,
  dueTime,
  todoist,
  todoistConfigured,
  TodoistError,
  type TodoistTask,
} from "@/lib/todoist";

// Two-way mirror between the day plan (day_tasks) and Todoist. trkr is the source of truth,
// Todoist is a mirror usable from its apps. Rows link through day_tasks.todoist_id; new trkr
// items live in a Todoist project called "trkr". When both sides differ, the later edit wins.

const PROVIDER = "todoist";
const PROJECT_NAME = "trkr";
const PULL_EVERY_MS = 60_000;

type Row = typeof schema.dayTasks.$inferSelect;
type Config = { projectId?: string; pendingDeletes?: string[]; lastPull?: Record<string, string> };

// ---------- Integration row (status, config) ----------

async function readConfig() {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, PROVIDER) });
  return { row, config: ((row?.config ?? {}) as Config) };
}

async function patchConfig(patch: Config) {
  const merged = sql`${schema.integrations.config} || ${JSON.stringify(patch)}::jsonb`;
  await db
    .insert(schema.integrations)
    .values({ provider: PROVIDER, config: patch })
    .onConflictDoUpdate({ target: schema.integrations.provider, set: { config: merged, updatedAt: new Date() } });
}

async function markPulled(date: string) {
  const iso = new Date().toISOString();
  const merged = sql`${schema.integrations.config} || jsonb_build_object('lastPull', coalesce(${schema.integrations.config}->'lastPull', '{}'::jsonb) || jsonb_build_object(${date}::text, ${iso}::text))`;
  await db
    .insert(schema.integrations)
    .values({ provider: PROVIDER, config: { lastPull: { [date]: iso } } })
    .onConflictDoUpdate({ target: schema.integrations.provider, set: { config: merged } });
}

async function record(error: string | null) {
  const patch = error
    ? { lastStatus: "error", lastError: error.slice(0, 300) }
    : { lastSyncAt: new Date(), lastStatus: "ok", lastError: null };
  await db
    .insert(schema.integrations)
    .values({ provider: PROVIDER, ...patch })
    .onConflictDoUpdate({ target: schema.integrations.provider, set: { ...patch, updatedAt: new Date() } });
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- The "trkr" project ----------

async function projectId({ verify = false } = {}) {
  const { config } = await readConfig();
  if (config.projectId) {
    if (!verify) return config.projectId;
    const p = await todoist.project(config.projectId);
    if (p && !p.is_archived && !p.is_deleted) return p.id;
  }
  const found = (await todoist.projects()).find((p) => p.name.toLowerCase() === PROJECT_NAME);
  const id = found?.id ?? (await todoist.createProject(PROJECT_NAME)).id;
  await patchConfig({ projectId: id });
  return id;
}

// ---------- Comparing the two sides ----------

type State = { title: string; notes: string | null; time: string | null; done: boolean };
type Remote = { task: TodoistTask; done: boolean; at: Date };

const localState = (r: Row): State => ({ title: r.title, notes: r.notes || null, time: r.time, done: r.done });
const remoteState = (r: Remote): State => ({
  title: r.task.content,
  notes: r.task.description || null,
  time: dueTime(r.task.due),
  done: r.done,
});
const sameState = (a: State, b: State) => a.title === b.title && a.notes === b.notes && a.time === b.time && a.done === b.done;

const remoteOf = (task: TodoistTask, done: boolean): Remote => ({
  task,
  done,
  at: new Date((done ? task.completed_at : null) ?? task.updated_at ?? 0),
});

// ---------- Push one item ----------

async function createRemote(row: Row, project: string) {
  const t = await todoist.create({
    content: row.title,
    description: row.notes ?? undefined,
    project_id: project,
    ...dueFields(row.date, row.time),
  });
  if (row.done) await todoist.close(t.id);
  await db
    .update(schema.dayTasks)
    .set({ todoistId: t.id, todoistSyncedAt: new Date() })
    .where(eq(schema.dayTasks.id, row.id));
  return t;
}

/**
 * Push one row after a local edit. `changed` names the tool inputs that changed (title, notes,
 * time, date, done); a row without a Todoist task yet is created whatever changed.
 */
export async function pushRow(row: Row, changed: string[] = []) {
  if (!row.todoistId) {
    await createRemote(row, await projectId());
    return;
  }
  const has = (...keys: string[]) => keys.some((k) => changed.includes(k));
  const body: Record<string, unknown> = {};
  if (has("title")) body.content = row.title;
  if (has("notes")) body.description = row.notes ?? "";
  if (has("time", "date")) Object.assign(body, dueFields(row.date, row.time));
  if (Object.keys(body).length) await todoist.update(row.todoistId, body);
  if (has("done")) await (row.done ? todoist.close(row.todoistId) : todoist.reopen(row.todoistId));
  await db.update(schema.dayTasks).set({ todoistSyncedAt: new Date() }).where(eq(schema.dayTasks.id, row.id));
}

/** Create Todoist tasks for rows that have none yet, in plan order. */
export async function pushNew(ids: string[]) {
  if (!ids.length) return;
  const rows = await db
    .select()
    .from(schema.dayTasks)
    .where(inArray(schema.dayTasks.id, ids))
    .orderBy(asc(schema.dayTasks.date), asc(schema.dayTasks.sortOrder));
  const project = await projectId();
  for (const row of rows) if (!row.todoistId) await createRemote(row, project);
}

// ---------- Deletions ----------

/** Delete Todoist tasks for rows removed locally. Queued first so a failure is retried by the next sync. */
export async function deleteRemote(ids: string[]) {
  if (!ids.length) return;
  const { config } = await readConfig();
  const queue = [...new Set([...(config.pendingDeletes ?? []), ...ids])];
  await patchConfig({ pendingDeletes: queue });
  await flushDeletes();
}

async function flushDeletes() {
  const { config } = await readConfig();
  const queue = config.pendingDeletes ?? [];
  if (!queue.length) return 0;
  const left: string[] = [];
  for (const id of queue) {
    try {
      await todoist.remove(id);
    } catch {
      left.push(id);
    }
  }
  await patchConfig({ pendingDeletes: left });
  return queue.length - left.length;
}

// ---------- Sync one day ----------

export type SyncSummary = {
  date: string;
  imported: number;
  pushed: number;
  pulledChanges: number;
  pushedChanges: number;
  deletedLocal: number;
  deletedRemote: number;
  moved: number;
};

export async function syncDate(date: string): Promise<SyncSummary> {
  const s: SyncSummary = { date, imported: 0, pushed: 0, pulledChanges: 0, pushedChanges: 0, deletedLocal: 0, deletedRemote: 0, moved: 0 };
  const project = await projectId({ verify: true });
  s.deletedRemote += await flushDeletes();
  const { config } = await readConfig();
  const pendingDelete = new Set(config.pendingDeletes ?? []);

  const [active, completedDue] = await Promise.all([todoist.activeTasks(), todoist.completedOn(date)]);
  const activeById = new Map(active.filter((t) => !t.is_deleted).map((t) => [t.id, t]));
  const doneById = new Map(completedDue.map((t) => [t.id, t]));
  const onDay = (t: TodoistTask) => dueDay(t.due) === date;

  const local = await db.select().from(schema.dayTasks).where(eq(schema.dayTasks.date, date)).orderBy(asc(schema.dayTasks.sortOrder));
  const now = new Date();

  // A linked row whose task left this date: rolled recurrence, moved to another day, or undated.
  const handleMoved = async (row: Row, t: TodoistTask) => {
    const day = dueDay(t.due);
    if (!day) return;
    if (t.due?.is_recurring && day > date) {
      // A recurring task rolled to its next occurrence: this one is done, the next imports on its day.
      await db
        .update(schema.dayTasks)
        .set({ done: true, doneAt: row.doneAt ?? now, todoistId: null, todoistSyncedAt: now, updatedAt: now })
        .where(eq(schema.dayTasks.id, row.id));
    } else {
      await moveTo(row.id, day);
      s.moved++;
    }
  };

  // Linked rows: find each one's Todoist counterpart.
  const pairs: [Row, Remote][] = [];
  const missing: Row[] = [];
  for (const row of local) {
    if (!row.todoistId) continue;
    const a = activeById.get(row.todoistId);
    const c = doneById.get(row.todoistId);
    if (a && onDay(a)) pairs.push([row, remoteOf(a, false)]);
    else if (a) await handleMoved(row, a);
    else if (c) pairs.push([row, remoteOf(c, true)]);
    else missing.push(row);
  }

  // Not in the active list and not completed due today: completed on another day, or deleted.
  if (missing.length) {
    const since = new Date(Math.min(...missing.map((r) => (r.todoistSyncedAt ?? r.createdAt).getTime())) - 3_600_000);
    const floor = Date.now() - 89 * 86_400_000;
    const completedSince = await todoist.completedSince(
      new Date(Math.max(since.getTime(), floor)).toISOString(),
      new Date(Date.now() + 86_400_000).toISOString(),
    );
    const completedIds = new Map(completedSince.map((t) => [t.id, t]));
    for (const row of missing) {
      const c = completedIds.get(row.todoistId!);
      if (c) {
        pairs.push([row, remoteOf(c, true)]);
        continue;
      }
      const t = await todoist.task(row.todoistId!);
      if (!t || t.is_deleted) {
        await db.delete(schema.dayTasks).where(eq(schema.dayTasks.id, row.id));
        s.deletedLocal++;
      } else if (onDay(t)) pairs.push([row, remoteOf(t, t.checked)]);
      else await handleMoved(row, t);
    }
  }

  // Reconcile differing pairs: the later edit wins.
  for (const [row, remote] of pairs) {
    const a = localState(row);
    const b = remoteState(remote);
    if (sameState(a, b)) {
      if (!row.todoistSyncedAt || row.updatedAt > row.todoistSyncedAt) {
        await db.update(schema.dayTasks).set({ todoistSyncedAt: now }).where(eq(schema.dayTasks.id, row.id));
      }
      continue;
    }
    const localChanged = !row.todoistSyncedAt || row.updatedAt > row.todoistSyncedAt;
    if (!localChanged || remote.at > row.updatedAt) {
      await db
        .update(schema.dayTasks)
        .set({
          title: b.title,
          notes: b.notes,
          time: b.time,
          done: b.done,
          doneAt: b.done ? new Date(remote.task.completed_at ?? row.doneAt ?? now) : null,
          todoistSyncedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.dayTasks.id, row.id));
      s.pulledChanges++;
    } else {
      const id = remote.task.id;
      const body: Record<string, unknown> = {};
      if (a.title !== b.title) body.content = a.title;
      if (a.notes !== b.notes) body.description = a.notes ?? "";
      if (a.time !== b.time) Object.assign(body, dueFields(date, a.time));
      if (Object.keys(body).length) await todoist.update(id, body);
      if (a.done !== b.done) await (a.done ? todoist.close(id) : todoist.reopen(id));
      await db.update(schema.dayTasks).set({ todoistSyncedAt: now }).where(eq(schema.dayTasks.id, row.id));
      s.pushedChanges++;
    }
  }

  // Todoist tasks on this date that are not linked to a row of this date: link, move or import.
  const linkedIds = new Set(local.map((r) => r.todoistId).filter(Boolean));
  const unlinked: Remote[] = [
    ...active.filter((t) => !t.is_deleted && onDay(t)).map((t) => remoteOf(t, false)),
    ...completedDue.filter(onDay).map((t) => remoteOf(t, true)),
  ].filter((r) => !linkedIds.has(r.task.id) && !pendingDelete.has(r.task.id));

  if (unlinked.length) {
    const elsewhere = await db
      .select()
      .from(schema.dayTasks)
      .where(inArray(schema.dayTasks.todoistId, unlinked.map((r) => r.task.id)));
    const byId = new Map(elsewhere.map((r) => [r.todoistId, r]));
    const free = local.filter((r) => !r.todoistId);
    unlinked.sort((x, y) => (x.task.day_order ?? 0) - (y.task.day_order ?? 0) || x.task.child_order - y.task.child_order);
    const [m] = await db.select({ m: max(schema.dayTasks.sortOrder) }).from(schema.dayTasks).where(eq(schema.dayTasks.date, date));
    let next = (m.m ?? -1) + 1;
    for (const r of unlinked) {
      const there = byId.get(r.task.id);
      if (there) {
        // Linked to a row on another day: Todoist moved it here.
        await db.update(schema.dayTasks).set({ date, sortOrder: next++, todoistSyncedAt: now }).where(eq(schema.dayTasks.id, there.id));
        s.moved++;
        continue;
      }
      // Same title as a not-yet-linked local row (e.g. a push that was cut short): adopt it.
      const twin = free.findIndex((f) => f.title === r.task.content);
      if (twin >= 0) {
        const [row] = free.splice(twin, 1);
        await db.update(schema.dayTasks).set({ todoistId: r.task.id, todoistSyncedAt: now }).where(eq(schema.dayTasks.id, row.id));
        continue;
      }
      await db.insert(schema.dayTasks).values({
        date,
        sortOrder: next++,
        title: r.task.content,
        notes: r.task.description || null,
        time: dueTime(r.task.due),
        done: r.done,
        doneAt: r.done ? new Date(r.task.completed_at ?? now) : null,
        source: "import",
        todoistId: r.task.id,
        todoistSyncedAt: now,
      });
      s.imported++;
    }
  }

  // Local rows with no Todoist task yet (imports are never pushed back, so a rolled recurring task is not duplicated).
  const toPush = await db
    .select()
    .from(schema.dayTasks)
    .where(and(eq(schema.dayTasks.date, date), sql`${schema.dayTasks.todoistId} is null`, sql`${schema.dayTasks.source} <> 'import'`))
    .orderBy(asc(schema.dayTasks.sortOrder));
  for (const row of toPush) {
    await createRemote(row, project);
    s.pushed++;
  }
  return s;
}

async function moveTo(id: string, date: string) {
  const [m] = await db.select({ m: max(schema.dayTasks.sortOrder) }).from(schema.dayTasks).where(eq(schema.dayTasks.date, date));
  await db
    .update(schema.dayTasks)
    .set({ date, sortOrder: (m.m ?? -1) + 1, todoistSyncedAt: new Date() })
    .where(eq(schema.dayTasks.id, id));
}

// ---------- Best-effort hooks for the day plan tools ----------

/**
 * Run a Todoist mirror step without ever failing the caller: skipped with no token, bounded by a
 * short timeout, errors recorded for todoist_status. The step may finish after the timeout.
 */
export async function mirror(step: () => Promise<unknown>, timeoutMs = 6000) {
  if (!todoistConfigured()) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      step(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch (e) {
    await record(message(e)).catch(() => {});
  } finally {
    clearTimeout(timer);
  }
}

/** Pull and reconcile a day unless that was done in the last minute. */
export async function pullIfStale(date: string) {
  const { config } = await readConfig();
  const last = config.lastPull?.[date];
  if (last && Date.now() - new Date(last).getTime() < PULL_EVERY_MS) return;
  await markPulled(date);
  await syncDate(date);
  await record(null);
}

// ---------- Tools ----------

export const todoistSync = defineTool({
  name: "todoist_sync",
  description:
    "Sync a day's plan with Todoist both ways (default today): imports Todoist tasks due that day, pushes plan items Todoist lacks (into the 'trkr' project), and carries ticks, edits and deletions across, the later edit winning. Needs TODOIST_API_TOKEN. Returns a summary of what changed.",
  input: z.object({ date: isoDate.optional().describe("Default today") }),
  async run({ date }) {
    if (!todoistConfigured()) throw new ToolError("Todoist is not connected: TODOIST_API_TOKEN is not set", 400);
    const d = date ?? localDate();
    try {
      await markPulled(d);
      const summary = await syncDate(d);
      await record(null);
      return summary;
    } catch (e) {
      await record(message(e)).catch(() => {});
      throw new ToolError(`Todoist sync failed: ${message(e)}`, e instanceof TodoistError && e.status === 401 ? 401 : 502);
    }
  },
});

export const todoistStatus = defineTool({
  name: "todoist_status",
  description:
    "Todoist mirror status: whether a token is set and valid, the 'trkr' project, last sync time and last error.",
  readOnly: true,
  input: z.object({}),
  async run() {
    const { row, config } = await readConfig();
    const configured = todoistConfigured();
    let connected = false;
    let problem: string | null = configured ? null : "TODOIST_API_TOKEN is not set";
    if (configured) {
      try {
        await todoist.ping();
        connected = true;
      } catch (e) {
        problem = message(e);
      }
    }
    return {
      configured,
      connected,
      problem,
      projectId: config.projectId ?? null,
      projectName: PROJECT_NAME,
      pendingDeletes: config.pendingDeletes?.length ?? 0,
      lastSyncAt: row?.lastSyncAt ?? null,
      lastStatus: row?.lastStatus ?? null,
      lastError: row?.lastError ?? null,
    };
  },
});

export default [todoistSync, todoistStatus];
