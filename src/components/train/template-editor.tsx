"use client";

import { ArrowDown, ArrowUp, Link2, Trash2, Unlink2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Chip, EmptyState, Input, PageHeader, Skeleton } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { linksFromSupersets, supersetBlocks, supersetsFromLinks } from "@/lib/strength/superset";
import { ExerciseSearchSheet } from "./exercise-search-sheet";
import { ExerciseImage } from "./exercise-image";
import { Stepper } from "./stepper";
import type { ExerciseCompact, TemplateDetail, TemplateTarget } from "./types";
import { useLoad } from "./use-load";

const GOALS = [
  { value: "longevity", label: "Longevity" },
  { value: "strength", label: "Strength" },
  { value: "hypertrophy", label: "Muscle" },
  { value: "climbing_support", label: "Climbing" },
] as const;

/** linkNext: done back to back with the next row (a superset). */
type Row = TemplateTarget & { key: string; name: string; image: string | null; linkNext: boolean };

let rowKey = 0;
const nextKey = () => `r${++rowKey}`;

/** Create or edit a template. Pass `id` to edit. */
export function TemplateEditor({ id }: { id?: string }) {
  const { data, error, loading, reload } = useLoad<TemplateDetail | null>(
    async () => (id ? callTool<TemplateDetail>("get_workout_template", { id }) : null),
    id ?? "new",
  );

  if (id && error) {
    return (
      <div className="flex flex-col items-start gap-3 pt-6">
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
        <Button variant="secondary" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (id && (loading || !data)) {
    return (
      <div className="flex flex-col gap-4 pt-6" aria-busy>
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
    );
  }
  return <Editor id={id} initial={data} />;
}

function Editor({ id, initial }: { id?: string; initial: TemplateDetail | null }) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [goal, setGoal] = useState<string | null>(initial?.goal ?? null);
  const [rows, setRows] = useState<Row[]>(() => {
    const links = linksFromSupersets(initial?.items ?? []);
    return (initial?.items ?? []).map((it, i) => ({
      key: nextKey(),
      exerciseId: it.exerciseId,
      name: it.name,
      image: it.image,
      sets: it.sets,
      reps: it.reps,
      repsMax: it.repsMax,
      weightKg: it.weightKg,
      restS: it.restS,
      notes: it.notes,
      linkNext: links[i],
    }));
  });
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState<"save" | "archive" | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const patch = (key: string, p: Partial<TemplateTarget>) =>
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const move = (i: number, dir: -1 | 1) =>
    setRows((cur) => {
      const j = i + dir;
      if (j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const remove = (key: string) => setRows((cur) => cur.filter((r) => r.key !== key));
  const toggleLink = (key: string) => setRows((cur) => cur.map((r) => (r.key === key ? { ...r, linkNext: !r.linkNext } : r)));
  // Labels like A1, A2 for rows in a superset
  const labels = new Map(
    supersetBlocks(supersetsFromLinks(rows.map((r) => r.linkNext)).map((superset, i) => ({ superset, key: rows[i].key }))).flatMap((b) =>
      b.items.map((x) => [x.item.key, x.label] as const),
    ),
  );

  function add(ex: ExerciseCompact) {
    setAddOpen(false);
    const timed = ex.tags.some((t) => ["hang", "carry"].includes(t));
    setRows((cur) => [
      ...cur,
      {
        key: nextKey(),
        exerciseId: ex.id,
        name: ex.name,
        image: ex.image,
        sets: 3,
        reps: timed ? 1 : 8,
        repsMax: timed ? undefined : 10,
        restS: 90,
        linkNext: false,
      },
    ]);
  }

  async function save() {
    if (!name.trim()) {
      setNameError("Give the template a name.");
      return;
    }
    setBusy("save");
    setError(null);
    const supersetIds = supersetsFromLinks(rows.map((r) => r.linkNext));
    try {
      await callTool("save_workout_template", {
        ...(id ? { id } : {}),
        name: name.trim(),
        ...(goal ? { goal } : {}),
        items: rows.map((r, i) => ({
          exerciseId: r.exerciseId,
          sets: r.sets,
          reps: r.reps,
          ...(r.repsMax && r.repsMax > r.reps ? { repsMax: r.repsMax } : {}),
          ...(r.weightKg ? { weightKg: r.weightKg } : {}),
          ...(r.restS != null ? { restS: r.restS } : {}),
          ...(r.notes ? { notes: r.notes } : {}),
          ...(supersetIds[i] ? { superset: supersetIds[i] } : {}),
        })),
      });
      router.push("/train");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the template.");
      setBusy(null);
    }
  }

  async function archive() {
    if (!id) return;
    setBusy("archive");
    setError(null);
    try {
      await callTool("delete_workout_template", { id });
      router.push("/train");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not archive the template.");
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader title={id ? "Edit template" : "New template"} />
      <div className="flex flex-col gap-6">
        <Card className="flex flex-col gap-5">
          <Input
            label="Name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            placeholder="Upper body, Monday"
            error={nameError}
            autoComplete="off"
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="label-caps pb-2">Goal (optional)</legend>
            <div className="flex flex-wrap gap-2">
              {GOALS.map((g) => (
                <Chip key={g.value} selected={goal === g.value} onClick={() => setGoal((cur) => (cur === g.value ? null : g.value))}>
                  {g.label}
                </Chip>
              ))}
            </div>
          </fieldset>
        </Card>

        {rows.length === 0 ? (
          <EmptyState
            kind="strength"
            title="No exercises yet"
            description="Add exercises from the library, then set sets, reps and rest for each."
            action={<Button onClick={() => setAddOpen(true)}>Add exercise</Button>}
          />
        ) : (
          <Card padded={false}>
            <ol>
              {rows.map((r, i) => (
                <li key={r.key} className="flex flex-col gap-4 border-t border-hairline p-4 first:border-t-0">
                  <div className="flex items-center gap-3">
                    <ExerciseImage src={r.image} alt="" className="size-12" />
                    <p className="min-w-0 flex-1 font-display text-lg font-bold leading-tight">
                      {labels.get(r.key) ? (
                        <span className="mr-2 rounded-sm bg-strength px-1.5 py-0.5 align-middle text-sm leading-none text-on-accent">{labels.get(r.key)}</span>
                      ) : null}
                      {r.name}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <Stepper compact label="Sets" value={String(r.sets)} onChange={(v) => patch(r.key, { sets: clampInt(v, 1, 20, r.sets) })} step={1} min={1} max={20} />
                    <Stepper compact label="Rest (s)" value={String(r.restS ?? 90)} onChange={(v) => patch(r.key, { restS: clampInt(v, 0, 600, r.restS ?? 90) })} step={15} max={600} />
                    <Stepper compact label="Reps" value={String(r.reps)} onChange={(v) => patch(r.key, { reps: clampInt(v, 1, 200, r.reps) })} step={1} min={1} max={200} />
                    <Stepper compact label="Up to" value={r.repsMax ? String(r.repsMax) : ""} placeholder="same" onChange={(v) => patch(r.key, { repsMax: v === "" ? undefined : clampInt(v, 1, 200, r.reps) })} step={1} min={1} max={200} />
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" className="shrink-0" aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp className="size-5" aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon" className="shrink-0" aria-label={`Move ${r.name} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown className="size-5" aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon" className="shrink-0" aria-label={`Remove ${r.name}`} onClick={() => remove(r.key)}>
                      <Trash2 className="size-5" aria-hidden />
                    </Button>
                  </div>
                  {i < rows.length - 1 ? (
                    <Button
                      variant={r.linkNext ? "secondary" : "ghost"}
                      className="self-stretch"
                      aria-pressed={r.linkNext}
                      onClick={() => toggleLink(r.key)}
                    >
                      {r.linkNext ? <Unlink2 className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
                      {r.linkNext ? `Superset with ${rows[i + 1].name}, tap to split` : `Superset with ${rows[i + 1].name}`}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ol>
          </Card>
        )}

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-3">
          {rows.length ? (
            <Button variant="secondary" size="lg" onClick={() => setAddOpen(true)}>
              Add exercise
            </Button>
          ) : null}
          <Button size="lg" onClick={save} loading={busy === "save"} disabled={busy != null}>
            Save template
          </Button>
          {id ? (
            confirmArchive ? (
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={() => setConfirmArchive(false)} disabled={busy != null}>
                  Keep it
                </Button>
                <Button variant="danger" className="flex-1" onClick={archive} loading={busy === "archive"} disabled={busy != null}>
                  Archive
                </Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmArchive(true)} disabled={busy != null}>
                Archive template
              </Button>
            )
          ) : null}
        </div>
      </div>
      <ExerciseSearchSheet open={addOpen} onClose={() => setAddOpen(false)} onPick={add} />
    </>
  );
}

function clampInt(v: string, min: number, max: number, fallback: number) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
