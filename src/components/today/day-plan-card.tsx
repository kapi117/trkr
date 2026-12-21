"use client";

import { ArrowDown, ArrowUp, Check, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import {
  ACTIVITY,
  Button,
  Card,
  Input,
  Textarea,
  cn,
  toActivityKind,
} from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { templatePreviewHref } from "@/components/train/links";
import type { DayTask } from "./types";

type Draft = { title: string; time: string; notes: string };

function loggedHint(task: DayTask) {
  const k = toActivityKind(task.kind);
  const label = k
    ? ACTIVITY[k].label
    : task.kind
      ? task.kind.charAt(0).toUpperCase() + task.kind.slice(1)
      : "Item";
  return `${label} logged`;
}

/**
 * The day's freeform plan: things the user dictated to the assistant (or typed here), ticked off by
 * hand. Writes are optimistic; the parent refreshes on the assistant's data-changed event.
 */
export function DayPlanCard({
  tasks,
  onChanged,
}: {
  tasks: DayTask[];
  onChanged: () => void;
}) {
  const [items, setItems] = useState(tasks);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: "", time: "", notes: "" });
  const [newTitle, setNewTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(0);
  const [prevTasks, setPrevTasks] = useState(tasks);

  // Take fresh server data unless a write is in flight (it would flicker the optimistic state).
  if (tasks !== prevTasks) {
    setPrevTasks(tasks);
    if (pending.current === 0) setItems(tasks);
  }

  /** Run a write, then refresh. On failure show why and fall back to server truth. */
  async function write(fn: () => Promise<void>) {
    pending.current += 1;
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save that. Try again.",
      );
    } finally {
      pending.current -= 1;
      if (pending.current === 0) onChanged();
    }
  }

  function toggle(t: DayTask) {
    const done = !(t.done || t.autoDone);
    setItems((cur) =>
      cur.map((x) => (x.id === t.id ? { ...x, done, autoDone: false } : x)),
    );
    void write(async () => {
      await callTool("update_day_task", { id: t.id, done });
    });
  }

  function startEdit(t: DayTask) {
    setEditingId(t.id);
    setDraft({ title: t.title, time: t.time ?? "", notes: t.notes ?? "" });
  }

  function save(t: DayTask) {
    const title = draft.title.trim();
    if (!title) return;
    const time = draft.time || null;
    const notes = draft.notes.trim() || null;
    setItems((cur) =>
      cur.map((x) => (x.id === t.id ? { ...x, title, time, notes } : x)),
    );
    setEditingId(null);
    void write(async () => {
      await callTool("update_day_task", { id: t.id, title, time, notes });
    });
  }

  function remove(t: DayTask) {
    setItems((cur) => cur.filter((x) => x.id !== t.id));
    setEditingId(null);
    void write(async () => {
      await callTool("delete_day_task", { id: t.id });
    });
  }

  function move(index: number, dir: -1 | 1) {
    const to = index + dir;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[index], next[to]] = [next[to], next[index]];
    const renumbered = next.map((x, i) => ({ ...x, sortOrder: i }));
    const changed = renumbered.filter((x, i) => next[i].sortOrder !== i);
    setItems(renumbered);
    void write(async () => {
      await Promise.all(
        changed.map((x) =>
          callTool("update_day_task", { id: x.id, sortOrder: x.sortOrder }),
        ),
      );
    });
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setNewTitle("");
    const temp: DayTask = {
      id: `tmp-${Date.now()}`,
      date: items[0]?.date ?? "",
      sortOrder: items.length,
      title,
      notes: null,
      time: null,
      kind: null,
      templateId: null,
      done: false,
      autoDone: false,
    };
    setItems((cur) => [...cur, temp]);
    void write(async () => {
      const res = await callTool<{ tasks: DayTask[] }>("plan_day", {
        tasks: [{ title }],
        mode: "append",
      });
      setItems(res.tasks);
    });
  }

  const doneCount = items.filter((t) => t.done || t.autoDone).length;

  return (
    <Card aria-labelledby="dayplan-h" className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2
          id="dayplan-h"
          className="font-display text-xl font-extrabold tracking-tight"
        >
          Day plan
        </h2>
        {items.length ? (
          <p className="text-sm font-medium tabular-nums text-ink-muted">
            {doneCount} of {items.length}
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-2 text-ink-muted">
          Tell the assistant your plan for today, or add items here.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-hairline border-t-2 border-line">
          {items.map((t, i) => {
            const done = t.done || t.autoDone;
            const editing = editingId === t.id;
            const pendingRow = t.id.startsWith("tmp-");
            return (
              <li key={t.id} className="py-1">
                {editing ? null : (
                  <div className="flex items-start gap-1">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={done}
                      aria-label={t.title}
                      disabled={pendingRow}
                      onClick={() => toggle(t)}
                      className="-ml-1 flex size-12 shrink-0 items-center justify-center rounded-sm"
                    >
                      <span
                        className={cn(
                          "flex size-7 items-center justify-center rounded-sm border-2 border-line transition-colors duration-150",
                          done ? "bg-nutrition text-on-accent" : "bg-surface",
                        )}
                      >
                        {done ? (
                          <Check
                            className="size-5"
                            strokeWidth={3}
                            aria-hidden
                          />
                        ) : null}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 py-3">
                      <div className="flex items-start justify-between gap-3">
                        {t.templateId ? (
                          <Link
                            href={templatePreviewHref(t.templateId)}
                            className={cn(
                              "min-w-0 font-medium leading-6 underline underline-offset-4",
                              done && "text-ink-muted line-through",
                            )}
                          >
                            {t.title}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEdit(t)}
                            disabled={pendingRow}
                            className={cn(
                              "min-w-0 text-left font-medium leading-6",
                              done && "text-ink-muted line-through",
                            )}
                          >
                            {t.title}
                          </button>
                        )}
                        {t.time ? (
                          <span className="shrink-0 text-sm font-bold leading-6 tabular-nums text-ink-muted">
                            {t.time}
                          </span>
                        ) : null}
                      </div>
                      {t.autoDone ? (
                        <p className="text-sm text-ink-muted">
                          {loggedHint(t)}
                        </p>
                      ) : null}
                      {t.notes ? (
                        <p className="text-sm text-ink-muted">{t.notes}</p>
                      ) : null}
                    </div>

                    {t.templateId ? (
                      <button
                        type="button"
                        aria-label={`Edit ${t.title}`}
                        onClick={() => startEdit(t)}
                        className="flex size-12 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:bg-sunken active:bg-sunken"
                      >
                        <Pencil className="size-4" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                )}

                {editing ? (
                  <form
                    className="flex flex-col gap-4 py-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      save(t);
                    }}
                  >
                    <Input
                      label="Title"
                      value={draft.title}
                      onChange={(e) =>
                        setDraft({ ...draft, title: e.target.value })
                      }
                      autoFocus
                    />
                    <Input
                      label="Time"
                      type="time"
                      value={draft.time}
                      onChange={(e) =>
                        setDraft({ ...draft, time: e.target.value })
                      }
                    />
                    <Textarea
                      label="Notes"
                      rows={2}
                      value={draft.notes}
                      onChange={(e) =>
                        setDraft({ ...draft, notes: e.target.value })
                      }
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!draft.title.trim()}
                      >
                        Save
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => remove(t)}
                        className="!text-danger"
                      >
                        Delete
                      </Button>
                      <div className="ml-auto flex gap-1">
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label="Move up"
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                          className="px-3"
                        >
                          <ArrowUp className="size-4" aria-hidden />
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label="Move down"
                          disabled={i === items.length - 1}
                          onClick={() => move(i, 1)}
                          className="px-3"
                        >
                          <ArrowDown className="size-4" aria-hidden />
                        </Button>
                      </div>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <form
        onSubmit={add}
        className={cn("flex items-end gap-2", items.length ? "mt-3" : "mt-4")}
      >
        <div className="min-w-0 flex-1">
          <Input
            label="Add item"
            hideLabel
            placeholder="Add item"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            enterKeyHint="done"
            autoComplete="off"
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          size="icon"
          aria-label="Add item"
          disabled={!newTitle.trim()}
        >
          <Plus className="size-5" aria-hidden />
        </Button>
      </form>
    </Card>
  );
}
