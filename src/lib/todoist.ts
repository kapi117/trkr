import { TZ } from "@/lib/time";

// Minimal Todoist API v1 client (https://developer.todoist.com/api/v1/). Bearer personal
// token from TODOIST_API_TOKEN. Retries 429 honouring Retry-After, times out every request.
// Only what the day-plan mirror needs: tasks (list, completed, create, update, close, reopen,
// delete) and projects (list, create).

const BASE = "https://api.todoist.com/api/v1";

export const todoistToken = () => process.env.TODOIST_API_TOKEN?.trim() || null;
export const todoistConfigured = () => !!todoistToken();

export class TodoistError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export type TodoistDue = {
  date: string; // YYYY-MM-DD
  datetime?: string | null; // legacy; v1 returns timed dues in `date`: floating "2026-10-17T19:00:00" or UTC "...Z"
  is_recurring?: boolean;
  string?: string;
};

export type TodoistTask = {
  id: string;
  content: string;
  description: string;
  project_id: string;
  checked: boolean;
  is_deleted?: boolean;
  due: TodoistDue | null;
  child_order: number;
  day_order?: number;
  updated_at: string | null;
  completed_at: string | null;
};

export type TodoistProject = { id: string; name: string };

type Page<T> = { results?: T[]; items?: T[]; next_cursor: string | null };

type Opts = { method?: string; query?: Record<string, string | number | undefined | null>; body?: unknown; timeoutMs?: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One authorised call. 204 and empty bodies resolve to null. */
export async function todoistRequest<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const token = todoistToken();
  if (!token) throw new TodoistError("TODOIST_API_TOKEN is not set", 401);
  const url = new URL(`${BASE}/${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { Authorization: `Bearer ${token}`, ...(opts.body ? { "Content-Type": "application/json" } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
        cache: "no-store",
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new TodoistError(timedOut ? "Todoist timed out" : "Could not reach Todoist", 0);
    }
    if (res.status === 429 && attempt < 2) {
      const wait = Math.min(Number(res.headers.get("retry-after")) || 2, 8);
      await sleep(wait * 1000);
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new TodoistError(`Todoist ${res.status}: ${text.slice(0, 200) || res.statusText}`, res.status);
    }
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }
}

/** Follows next_cursor until exhausted (capped). */
async function all<T>(path: string, query: Record<string, string | number | undefined>, maxPages = 25): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < maxPages; i++) {
    const page: Page<T> = await todoistRequest<Page<T>>(path, { query: { ...query, limit: 200, cursor } });
    out.push(...(page.results ?? page.items ?? []));
    cursor = page.next_cursor;
    if (!cursor) break;
  }
  return out;
}

// ---------- Time helpers ----------

function offsetMinutes(d: Date) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return Math.round((Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - d.getTime()) / 60000);
}

/** Local wall-clock date + "HH:MM" in TZ as a UTC ISO string without milliseconds. */
export function localToUtcIso(date: string, time: string) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let t = wall - offsetMinutes(new Date(wall)) * 60000;
  t = wall - offsetMinutes(new Date(t)) * 60000; // second pass settles DST edges
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** v1 puts a timed due's datetime in `date` ("2026-10-17T10:15:00Z"); older shapes use `datetime`. */
const dueStamp = (due: TodoistDue | null) => due?.datetime || (due && due.date.length > 10 ? due.date : null);

/** "HH:MM" local time of a Todoist due, or null when it is date-only. Floating times are taken as written. */
export function dueTime(due: TodoistDue | null) {
  const dt = dueStamp(due);
  if (!dt) return null;
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(dt)) {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(dt));
    return parts;
  }
  return dt.slice(11, 16);
}

/** Local calendar date of a Todoist due (UTC datetimes are shifted into TZ). */
export function dueDay(due: TodoistDue | null) {
  const dt = dueStamp(due);
  if (dt && /(Z|[+-]\d{2}:?\d{2})$/.test(dt)) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(dt));
  }
  return due?.date?.slice(0, 10) ?? null;
}

/** Request fields for a due: a date, plus a time when given. */
export function dueFields(date: string, time: string | null | undefined) {
  return time ? { due_datetime: localToUtcIso(date, time) } : { due_date: date };
}

// ---------- Endpoints ----------

export type TaskWrite = {
  content?: string;
  description?: string;
  project_id?: string;
  due_date?: string;
  due_datetime?: string;
};

export const todoist = {
  /** Cheap token check. */
  ping: () => todoistRequest("projects", { query: { limit: 1 }, timeoutMs: 6000 }),

  /** All active tasks (the filter endpoint's syntax is locale-fussy, so list and select by due date). */
  activeTasks: () => all<TodoistTask>("tasks", {}),

  /** Tasks completed whose due date falls on `date` (UTC day bounds widened by a day each way, caller re-checks). */
  completedOn: (date: string) =>
    all<TodoistTask>("tasks/completed/by_due_date", {
      since: `${shift(date, -1)}T00:00:00Z`,
      until: `${shift(date, 1)}T23:59:59Z`,
    }),

  /** Tasks completed between two instants, any due date. */
  completedSince: (since: string, until: string) => all<TodoistTask>("tasks/completed/by_completion_date", { since, until }),

  /** One task or null when gone. Completed tasks come back with checked true. */
  task: async (id: string) => {
    try {
      return await todoistRequest<TodoistTask>(`tasks/${encodeURIComponent(id)}`);
    } catch (e) {
      if (e instanceof TodoistError && (e.status === 404 || e.status === 410)) return null;
      throw e;
    }
  },

  create: (body: TaskWrite & { content: string }) => todoistRequest<TodoistTask>("tasks", { method: "POST", body }),
  update: (id: string, body: TaskWrite) => todoistRequest<TodoistTask>(`tasks/${encodeURIComponent(id)}`, { method: "POST", body }),
  close: (id: string) => todoistRequest(`tasks/${encodeURIComponent(id)}/close`, { method: "POST" }),
  reopen: (id: string) => todoistRequest(`tasks/${encodeURIComponent(id)}/reopen`, { method: "POST" }),
  /** Idempotent: an already deleted task counts as deleted. */
  remove: async (id: string) => {
    try {
      await todoistRequest(`tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (e) {
      if (!(e instanceof TodoistError && (e.status === 404 || e.status === 410))) throw e;
    }
  },

  projects: () => all<TodoistProject>("projects", {}),
  project: async (id: string) => {
    try {
      return await todoistRequest<TodoistProject & { is_archived?: boolean; is_deleted?: boolean }>(`projects/${encodeURIComponent(id)}`);
    } catch (e) {
      if (e instanceof TodoistError && (e.status === 404 || e.status === 410)) return null;
      throw e;
    }
  },
  createProject: (name: string) => todoistRequest<TodoistProject>("projects", { method: "POST", body: { name } }),
};

function shift(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
