// A persistent, ordered queue of writes for the live gym session.
//
// The phone applies every change to the screen first, then queues the tool call here. The
// queue is replayed strictly in order, one call at a time, whenever the connection allows.
// Pure: storage and the network call are injected, so it runs the same in tests.
//
// Idempotency: new sets carry a client-generated uuid and log_set ignores an id it already
// has, so replaying a call whose response was lost never duplicates a set. A delete that
// finds nothing (404) counts as done. finish_workout carries the endedAt of the tap.
//
// Coalescing keeps ordering simple. An edit or delete of a set whose log_set has never been
// sent is folded into that log_set (or cancels it). Once a call has been attempted it may
// already be applied on the server, so it is never changed again: later edits queue after it.

export type OutboxOp = {
  /** Unique per queued call */
  key: string;
  tool: string;
  /** The session it belongs to, so the screen can ask what is still pending */
  activityId: string;
  input: Record<string, unknown>;
  createdAt: number;
  /** Times this call was sent without a confirmed answer */
  attempts: number;
};

export type OutboxStorage = {
  load(): OutboxOp[];
  save(ops: OutboxOp[]): void;
};

/** What a failed send means for the queue. */
export class SendFailure extends Error {
  constructor(
    message: string,
    /** HTTP status, or null when no answer came back */
    public status: number | null,
    /** True when the request was certainly never sent (the phone knew it was offline) */
    public notSent = false,
  ) {
    super(message);
  }
}

export type Sender = (tool: string, input: Record<string, unknown>) => Promise<unknown>;

export type Rejected = { key: string; tool: string; activityId: string; input: Record<string, unknown>; message: string };

export type OutboxState = {
  pending: number;
  syncing: boolean;
  /** Why the last flush stopped with work left: no connection, or the session cookie expired */
  blocked: "network" | "auth" | null;
  /** Calls the server refused for good (bad input, session gone). Dropped from the queue. */
  rejected: Rejected[];
};

const DELETES = new Set(["delete_set", "delete_activity"]);

/** Decide what a send failure means: try again later, stop for sign-in, done, or drop. */
export function classify(tool: string, e: unknown): "retry" | "auth" | "done" | "reject" {
  const status = e instanceof SendFailure ? e.status : null;
  if (status == null) return "retry";
  if (status === 401) return "auth";
  if (status === 404 && DELETES.has(tool)) return "done";
  if (status === 408 || status === 429 || status >= 500) return "retry";
  return "reject";
}

let keySeq = 0;
const newKey = () => `${Date.now().toString(36)}-${(++keySeq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class Outbox {
  private ops: OutboxOp[];
  private inflight: string | null = null;
  private flushing: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private snapshot: OutboxState;
  private blocked: OutboxState["blocked"] = null;
  private rejected: Rejected[] = [];

  constructor(
    private storage: OutboxStorage,
    private send: Sender,
    private now: () => number = Date.now,
  ) {
    this.ops = storage.load();
    this.snapshot = this.compute();
  }

  /** Current state, stable between changes (safe for useSyncExternalStore). */
  getState = (): OutboxState => this.snapshot;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** Queued calls, oldest first. Optionally only one session's. */
  pending(activityId?: string): OutboxOp[] {
    return this.ops.filter((o) => activityId == null || o.activityId === activityId);
  }

  /** Queue one call, folding it into an unsent one where that is safe. */
  enqueue(tool: string, activityId: string, input: Record<string, unknown>) {
    const setId = typeof input.id === "string" ? input.id : null;
    // A call may already be applied once it has been sent: never rewrite it
    const open = (o: OutboxOp) => o.key !== this.inflight && o.attempts === 0;
    const unsentCreate = setId ? this.ops.find((o) => o.tool === "log_set" && o.input.id === setId && open(o)) : undefined;

    if (tool === "log_set" && setId && this.ops.some((o) => o.tool === "log_set" && o.input.id === setId)) {
      return; // the same set queued twice (double tap, replayed handler)
    }

    if (tool === "update_set" && setId) {
      const patch = { ...input };
      delete patch.id;
      if (unsentCreate) {
        unsentCreate.input = { ...unsentCreate.input, ...patch };
        return this.commit();
      }
      const unsentEdit = this.ops.find((o) => o.tool === "update_set" && o.input.id === setId && open(o));
      if (unsentEdit) {
        unsentEdit.input = { ...unsentEdit.input, ...patch };
        return this.commit();
      }
    }

    if (tool === "delete_set" && setId) {
      // Unsent edits of this set are moot
      this.ops = this.ops.filter((o) => !(o.tool === "update_set" && o.input.id === setId && open(o)));
      if (unsentCreate) {
        // Never reached the server: nothing to delete there
        this.ops = this.ops.filter((o) => o !== unsentCreate);
        return this.commit();
      }
    }

    this.ops.push({ key: newKey(), tool, activityId, input: { ...input }, createdAt: this.now(), attempts: 0 });
    this.commit();
  }

  /** Forget a session's unsent calls (it was discarded). A call already in flight is left alone. */
  drop(activityId: string) {
    this.ops = this.ops.filter((o) => o.activityId !== activityId || o.key === this.inflight);
    this.commit();
  }

  /** Forget refused calls the screen has shown. */
  dismissRejected() {
    this.rejected = [];
    this.emit();
  }

  /**
   * Send queued calls in order until the queue is empty or a call can't get through.
   * Only one flush runs at a time; a second caller gets the running one.
   */
  flush(): Promise<OutboxState> {
    this.flushing ??= this.run().finally(() => {
      this.flushing = null;
      this.emit();
    });
    this.emit();
    return this.flushing.then(() => this.snapshot);
  }

  private async run(): Promise<void> {
    this.blocked = null;
    while (this.ops.length) {
      const op = this.ops[0];
      this.inflight = op.key;
      op.attempts++;
      this.save();
      try {
        await this.send(op.tool, op.input);
        this.remove(op);
      } catch (e) {
        // Never left the phone, so it is still safe to fold later edits into it
        if (e instanceof SendFailure && e.notSent) op.attempts--;
        const kind = classify(op.tool, e);
        if (kind === "done") {
          this.remove(op);
        } else if (kind === "reject") {
          this.remove(op);
          this.rejected = [
            ...this.rejected,
            { key: op.key, tool: op.tool, activityId: op.activityId, input: op.input, message: e instanceof Error ? e.message : "Refused" },
          ];
          // Later edits of a set the server refused to create can't work either
          if (op.tool === "log_set") this.dropDependents(op.input.id);
        } else {
          this.blocked = kind === "auth" ? "auth" : "network";
          break;
        }
      } finally {
        this.inflight = null;
      }
    }
    this.commit();
  }

  private dropDependents(setId: unknown) {
    if (typeof setId !== "string") return;
    this.ops = this.ops.filter((o) => !((o.tool === "update_set" || o.tool === "delete_set") && o.input.id === setId));
  }

  private remove(op: OutboxOp) {
    this.ops = this.ops.filter((o) => o !== op);
    this.commit();
  }

  private save() {
    try {
      this.storage.save(this.ops);
    } catch {
      // Storage full or blocked: the queue still works for this page
    }
  }

  private commit() {
    this.save();
    this.emit();
  }

  private compute(): OutboxState {
    return {
      pending: this.ops.length,
      syncing: this.flushing != null,
      blocked: this.ops.length ? this.blocked : null,
      rejected: this.rejected,
    };
  }

  private emit() {
    const next = this.compute();
    const s = this.snapshot;
    if (s.pending === next.pending && s.syncing === next.syncing && s.blocked === next.blocked && s.rejected === next.rejected) return;
    this.snapshot = next;
    for (const fn of this.listeners) fn();
  }
}

/** localStorage-backed storage. Survives a reload and the WebView being killed. */
export function localStorageStore(key: string): OutboxStorage {
  return {
    load() {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        const ops = raw ? (JSON.parse(raw) as OutboxOp[]) : [];
        return Array.isArray(ops) ? ops : [];
      } catch {
        return [];
      }
    },
    save(ops) {
      if (ops.length) globalThis.localStorage?.setItem(key, JSON.stringify(ops));
      else globalThis.localStorage?.removeItem(key);
    },
  };
}
