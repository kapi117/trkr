import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { afterSet, linksFromSupersets, normalizeSupersets, supersetBlocks, supersetsFromLinks, type SessionState } from "./superset";

describe("supersetBlocks", () => {
  it("groups consecutive items with the same id and letters them in order", () => {
    const blocks = supersetBlocks([
      { n: "press" },
      { n: "chest", superset: "X" },
      { n: "row", superset: "X" },
      { n: "curl", superset: "Q" },
      { n: "ext", superset: "Q" },
      { n: "calf" },
    ]);
    assert.deepEqual(
      blocks.map((b) => [b.letter, b.items.map((x) => `${x.label ?? "-"}:${x.item.n}`)]),
      [
        [null, ["-:press"]],
        ["A", ["A1:chest", "A2:row"]],
        ["B", ["B1:curl", "B2:ext"]],
        [null, ["-:calf"]],
      ],
    );
  });

  it("treats a lone tagged item as a normal exercise", () => {
    const blocks = supersetBlocks([{ superset: "A" }, {}, { superset: "A" }]);
    assert.deepEqual(blocks.map((b) => b.letter), [null, null, null]);
  });
});

describe("links <-> ids", () => {
  it("round-trips editor links", () => {
    const links = [false, true, false, true, true, false];
    const ids = supersetsFromLinks(links);
    assert.deepEqual(ids, [undefined, "A", "A", "B", "B", "B"]);
    assert.deepEqual(linksFromSupersets(ids.map((superset) => ({ superset }))), links);
  });

  it("ignores a link on the last row", () => {
    assert.deepEqual(supersetsFromLinks([false, true]), [undefined, undefined]);
  });

  it("normalizes stray ids", () => {
    const out = normalizeSupersets([{ k: 1, superset: "Z" }, { k: 2 }, { k: 3, superset: "Y" }, { k: 4, superset: "Y" }]);
    assert.deepEqual(out, [{ k: 1 }, { k: 2 }, { k: 3, superset: "A" }, { k: 4, superset: "A" }]);
  });
});

describe("afterSet", () => {
  const s = (id: string, working: number, planned: number | null, superset?: string): SessionState => ({ id, working, planned, superset });

  it("goes to the partner without rest, then rests and comes back", () => {
    let items = [s("legs", 3, 3), s("chest", 1, 3, "A"), s("row", 0, 3, "A"), s("calf", 0, 2)];
    assert.deepEqual(afterSet(items, "chest"), { rest: false, nextId: "row" });
    items = [s("legs", 3, 3), s("chest", 1, 3, "A"), s("row", 1, 3, "A"), s("calf", 0, 2)];
    assert.deepEqual(afterSet(items, "row"), { rest: true, nextId: "chest" });
  });

  it("moves past the superset when every member is done", () => {
    const items = [s("chest", 3, 3, "A"), s("row", 3, 3, "A"), s("calf", 0, 2)];
    assert.deepEqual(afterSet(items, "row"), { rest: true, nextId: "calf" });
  });

  it("handles starting with the second exercise", () => {
    const items = [s("chest", 0, 3, "A"), s("row", 1, 3, "A")];
    assert.deepEqual(afterSet(items, "row"), { rest: false, nextId: "chest" });
  });

  it("keeps the partner going when one side is finished early", () => {
    const items = [s("chest", 3, 3, "A"), s("row", 2, 3, "A")];
    assert.deepEqual(afterSet(items, "row"), { rest: true, nextId: null });
  });

  it("plain exercises rest and advance only when done", () => {
    const items = [s("a", 1, 3), s("b", 0, 3)];
    assert.deepEqual(afterSet(items, "a"), { rest: true, nextId: null });
    assert.deepEqual(afterSet([s("a", 3, 3), s("b", 0, 3)], "a"), { rest: true, nextId: "b" });
  });
});
