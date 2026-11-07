import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Outbox, SendFailure, type OutboxOp, type OutboxStorage } from "./outbox";

const ACT = "11111111-1111-4111-8111-111111111111";

function memory(initial: OutboxOp[] = []): OutboxStorage & { saved: OutboxOp[] } {
  const store = {
    saved: initial,
    load: () => JSON.parse(JSON.stringify(store.saved)) as OutboxOp[],
    save: (ops: OutboxOp[]) => {
      store.saved = JSON.parse(JSON.stringify(ops));
    },
  };
  return store;
}

/**
 * A fake server for sets: log_set ignores an id it already has (like the real tool),
 * update and delete 404 on unknown ids. `down` makes every call fail without reaching it;
 * `loseNext` applies the next call but throws as if the response never arrived.
 */
function fakeServer() {
  const rows = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  const s = {
    rows,
    calls,
    down: false,
    loseNext: false,
    finished: null as Record<string, unknown> | null,
    send: async (tool: string, input: Record<string, unknown>) => {
      if (s.down) throw new SendFailure("offline", null);
      calls.push(`${tool}:${String(input.id ?? input.activityId)}`);
      const id = input.id as string;
      if (tool === "log_set") {
        if (!rows.has(id)) rows.set(id, { ...input });
      } else if (tool === "update_set") {
        if (!rows.has(id)) throw new SendFailure("Set not found", 404);
        rows.set(id, { ...rows.get(id), ...input });
      } else if (tool === "delete_set") {
        if (!rows.delete(id)) throw new SendFailure("Set not found", 404);
      } else if (tool === "finish_workout") {
        s.finished = input;
      }
      if (s.loseNext) {
        s.loseNext = false;
        throw new SendFailure("timeout", null);
      }
      return { ok: true };
    },
  };
  return s;
}

describe("outbox", () => {
  it("replays queued calls in order once the connection returns", async () => {
    const server = fakeServer();
    server.down = true;
    const box = new Outbox(memory(), server.send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    box.enqueue("log_set", ACT, { id: "b", reps: 5 });
    box.enqueue("finish_workout", ACT, { activityId: ACT, endedAt: "2026-11-07T18:00:00Z" });

    let state = await box.flush();
    assert.equal(state.pending, 3);
    assert.equal(state.blocked, "network");

    server.down = false;
    state = await box.flush();
    assert.equal(state.pending, 0);
    assert.equal(state.blocked, null);
    assert.deepEqual(server.calls, ["log_set:a", "log_set:b", `finish_workout:${ACT}`]);
    assert.equal(server.finished?.endedAt, "2026-11-07T18:00:00Z");
  });

  it("survives a reload: the queue is read back from storage", async () => {
    const storage = memory();
    const server = fakeServer();
    server.down = true;
    const first = new Outbox(storage, server.send);
    first.enqueue("log_set", ACT, { id: "a", reps: 8 });
    await first.flush();

    server.down = false;
    const second = new Outbox(storage, server.send);
    assert.equal(second.getState().pending, 1);
    await second.flush();
    assert.equal(server.rows.size, 1);
    assert.equal(storage.saved.length, 0);
  });

  it("does not duplicate a set when the response to log_set was lost", async () => {
    const server = fakeServer();
    const box = new Outbox(memory(), server.send);
    server.loseNext = true;
    box.enqueue("log_set", ACT, { id: "a", reps: 5, weightKg: 60 });

    let state = await box.flush();
    assert.equal(state.pending, 1, "unconfirmed, so still queued");
    assert.equal(server.rows.size, 1, "but the server has it");

    state = await box.flush();
    assert.equal(state.pending, 0);
    assert.equal(server.rows.size, 1);
    assert.deepEqual(server.calls, ["log_set:a", "log_set:a"]);
  });

  it("keeps an edit made after an unconfirmed log_set as its own call", async () => {
    const server = fakeServer();
    const box = new Outbox(memory(), server.send);
    server.loseNext = true;
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    await box.flush();

    // The set may already exist, so folding the edit into the create would lose it
    box.enqueue("update_set", ACT, { id: "a", reps: 6 });
    assert.equal(box.pending().length, 2);
    await box.flush();
    assert.equal(server.rows.get("a")?.reps, 6);
  });

  it("still folds edits when the earlier attempt never left the phone", async () => {
    let online = false;
    const server = fakeServer();
    const send = async (tool: string, input: Record<string, unknown>) => {
      if (!online) throw new SendFailure("Offline", null, true);
      return server.send(tool, input);
    };
    const box = new Outbox(memory(), send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    await box.flush();
    box.enqueue("update_set", ACT, { id: "a", reps: 6 });
    box.enqueue("log_set", ACT, { id: "b", reps: 5 });
    box.enqueue("delete_set", ACT, { id: "b" });
    assert.deepEqual(box.pending().map((o) => o.tool), ["log_set"]);
    online = true;
    await box.flush();
    assert.deepEqual(server.calls, ["log_set:a"]);
    assert.equal(server.rows.get("a")?.reps, 6);
  });

  it("folds edits of an unsent set into its log_set", async () => {
    const server = fakeServer();
    server.down = true;
    const box = new Outbox(memory(), server.send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5, weightKg: 60, isWarmup: false });
    box.enqueue("update_set", ACT, { id: "a", reps: 6 });
    box.enqueue("update_set", ACT, { id: "a", weightKg: 62.5 });
    assert.equal(box.pending().length, 1);
    assert.deepEqual(box.pending()[0].input, { id: "a", reps: 6, weightKg: 62.5, isWarmup: false });

    server.down = false;
    await box.flush();
    assert.deepEqual(server.calls, ["log_set:a"]);
    assert.equal(server.rows.get("a")?.reps, 6);
  });

  it("drops a set that is deleted before it was ever sent", async () => {
    const server = fakeServer();
    server.down = true;
    const box = new Outbox(memory(), server.send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    box.enqueue("update_set", ACT, { id: "a", reps: 7 });
    box.enqueue("log_set", ACT, { id: "b", reps: 5 });
    box.enqueue("delete_set", ACT, { id: "a" });
    assert.deepEqual(
      box.pending().map((o) => `${o.tool}:${o.input.id}`),
      ["log_set:b"],
    );
  });

  it("orders an edit after the create while the create is in flight", async () => {
    let release: () => void = () => {};
    const server = fakeServer();
    const gate = new Promise<void>((r) => (release = r));
    const send = async (tool: string, input: Record<string, unknown>) => {
      if (tool === "log_set") await gate;
      return server.send(tool, input);
    };
    const box = new Outbox(memory(), send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    const running = box.flush();
    box.enqueue("update_set", ACT, { id: "a", reps: 9 });
    box.enqueue("delete_set", ACT, { id: "a" });
    assert.deepEqual(
      box.pending().map((o) => o.tool),
      ["log_set", "delete_set"],
      "the in-flight create is untouched; the unsent edit is moot once deleted",
    );
    release();
    await running;
    assert.deepEqual(server.calls, ["log_set:a", "delete_set:a"]);
    assert.equal(server.rows.size, 0);
  });

  it("treats a repeated delete (404) as done", async () => {
    const server = fakeServer();
    const box = new Outbox(memory(), server.send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    await box.flush();
    server.loseNext = true;
    box.enqueue("delete_set", ACT, { id: "a" });
    await box.flush();
    const state = await box.flush();
    assert.equal(state.pending, 0);
    assert.equal(state.rejected.length, 0);
  });

  it("ignores the same log_set queued twice", () => {
    const box = new Outbox(memory(), fakeServer().send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    assert.equal(box.pending().length, 1);
  });

  it("drops a refused call and its later edits, reports it, and carries on", async () => {
    const calls: string[] = [];
    let up = false;
    const send = async (tool: string, input: Record<string, unknown>) => {
      if (!up) throw new SendFailure("offline", null);
      calls.push(`${tool}:${input.id}`);
      if (input.id === "bad") throw new SendFailure("Provide reps, durationS or distanceM", 422);
    };
    const box = new Outbox(memory(), send);
    box.enqueue("log_set", ACT, { id: "bad" });
    await box.flush();
    // queued after an attempt, so not folded into the create
    box.enqueue("update_set", ACT, { id: "bad", reps: 3 });
    box.enqueue("log_set", ACT, { id: "good", reps: 5 });
    up = true;
    const state = await box.flush();
    assert.equal(state.pending, 0);
    assert.equal(state.rejected.length, 1);
    assert.match(state.rejected[0].message, /Provide reps/);
    assert.deepEqual(calls, ["log_set:bad", "log_set:good"]);
  });

  it("stops on an expired session without dropping anything", async () => {
    const send = async () => {
      throw new SendFailure("Session expired", 401);
    };
    const box = new Outbox(memory(), send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    const state = await box.flush();
    assert.equal(state.pending, 1);
    assert.equal(state.blocked, "auth");
  });

  it("runs one flush at a time", async () => {
    const server = fakeServer();
    const box = new Outbox(memory(), server.send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    box.enqueue("log_set", ACT, { id: "b", reps: 5 });
    await Promise.all([box.flush(), box.flush(), box.flush()]);
    assert.deepEqual(server.calls, ["log_set:a", "log_set:b"]);
  });

  it("filters pending calls by session", () => {
    const box = new Outbox(memory(), fakeServer().send);
    box.enqueue("log_set", ACT, { id: "a", reps: 5 });
    box.enqueue("log_set", "other", { id: "b", reps: 5 });
    assert.equal(box.pending(ACT).length, 1);
    assert.equal(box.pending().length, 2);
  });
});
