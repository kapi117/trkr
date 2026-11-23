// Supersets: two or more exercises done back to back, resting only after the last one.
// Stored on template and session items as `superset` (a group id, e.g. "A"). Consecutive
// items with the same non-empty id form one superset; a lone tagged item is a normal exercise.

export type SupersetTagged = { superset?: string | null };

export type Block<T> = {
  /** Display letter ("A", "B"...) when this block is a superset, null for a single exercise. */
  letter: string | null;
  items: { item: T; label: string | null }[];
};

const letterFor = (n: number) => String.fromCharCode(65 + (n % 26));

/** Group items into display blocks. Superset letters are renumbered A, B, C in order. */
export function supersetBlocks<T extends SupersetTagged>(items: T[]): Block<T>[] {
  const blocks: Block<T>[] = [];
  let letters = 0;
  for (let i = 0; i < items.length; ) {
    const tag = items[i].superset || null;
    let j = i + 1;
    if (tag) while (j < items.length && items[j].superset === tag) j++;
    const group = items.slice(i, j);
    if (group.length > 1) {
      const letter = letterFor(letters++);
      blocks.push({ letter, items: group.map((item, k) => ({ item, label: `${letter}${k + 1}` })) });
    } else {
      blocks.push({ letter: null, items: [{ item: group[0], label: null }] });
    }
    i = j;
  }
  return blocks;
}

/** Superset ids from "linked to the next exercise" flags (editor rows). */
export function supersetsFromLinks(linkNext: boolean[]): (string | undefined)[] {
  const out: (string | undefined)[] = new Array(linkNext.length).fill(undefined);
  let n = 0;
  for (let i = 0; i < linkNext.length; i++) {
    const linkedFromPrev = i > 0 && linkNext[i - 1];
    if (linkedFromPrev) out[i] = out[i - 1];
    else if (linkNext[i] && i + 1 < linkNext.length) out[i] = letterFor(n++);
  }
  return out;
}

/** "Linked to the next exercise" flags from stored superset ids. */
export function linksFromSupersets(items: SupersetTagged[]): boolean[] {
  return items.map((it, i) => Boolean(it.superset) && i + 1 < items.length && items[i + 1].superset === it.superset);
}

/** Clean superset ids: drop ones that do not join at least two consecutive items. */
export function normalizeSupersets<T extends SupersetTagged>(items: T[]): T[] {
  const links = linksFromSupersets(items);
  const ids = supersetsFromLinks(links);
  return items.map((it, i) => {
    const rest = { ...it };
    delete rest.superset;
    return (ids[i] ? { ...rest, superset: ids[i] } : rest) as T;
  });
}

export type SessionState = { id: string; superset?: string | null; working: number; planned: number | null };

/**
 * What happens after a working set in a live session.
 * Inside a superset: go straight to the partner that has not done this round yet, no rest.
 * After the last exercise of the round: rest, then back to the first one still needing sets.
 * Outside a superset (or when the superset is finished): rest, and move on once the exercise is done.
 */
export function afterSet(items: SessionState[], loggedId: string): { rest: boolean; nextId: string | null } {
  const at = items.findIndex((i) => i.id === loggedId);
  if (at === -1) return { rest: true, nextId: null };
  const cur = items[at];
  const done = (i: SessionState) => i.planned != null && i.working >= i.planned;

  const block = supersetBlocks(items).find((b) => b.items.some((x) => x.item.id === loggedId));
  if (block && block.letter) {
    const members = block.items.map((x) => x.item);
    const idx = members.findIndex((m) => m.id === loggedId);
    // A partner that still owes a set for this round (later ones first)
    const order = [...members.slice(idx + 1), ...members.slice(0, idx)];
    const partner = order.find((m) => !done(m) && m.working < cur.working);
    if (partner) return { rest: false, nextId: partner.id };
    const again = members.find((m) => !done(m));
    if (again) return { rest: true, nextId: again.id === loggedId ? null : again.id };
    const lastIdx = items.findIndex((i) => i.id === members[members.length - 1].id);
    const after = items.slice(lastIdx + 1).find((i) => !done(i));
    return { rest: true, nextId: after?.id ?? null };
  }

  if (!done(cur)) return { rest: true, nextId: null };
  const after = items.slice(at + 1).find((i) => !done(i));
  return { rest: true, nextId: after?.id ?? null };
}
