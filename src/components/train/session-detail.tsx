"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button, Card, PageHeader, Stat } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { bestSetOf, volumeOf } from "@/lib/strength/progression";
import { fmtDay, fmtNum, fmtSet, fmtTime, fmtVolume } from "./format";
import type { ActivityDetail } from "./types";

type Props = {
  data: ActivityDetail;
  /** Best estimated 1RM per exercise from before this session, to show a quiet comparison. */
  prevBest?: Record<string, number>;
  justFinished?: boolean;
};

/** Calm summary of a completed strength session. No badges, no streaks. */
export function SessionDetail({ data, prevBest, justFinished }: Props) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; sets: ActivityDetail["sets"][number]["set"][] }>();
    for (const r of data.sets) {
      const g = map.get(r.exercise.id) ?? { id: r.exercise.id, name: r.exercise.name, sets: [] };
      g.sets.push(r.set);
      map.set(r.exercise.id, g);
    }
    return [...map.values()].map((g) => ({
      ...g,
      working: g.sets.filter((s) => !s.isWarmup).length,
      volume: volumeOf(g.sets),
      best: bestSetOf(g.sets),
    }));
  }, [data.sets]);

  const totalSets = groups.reduce((a, g) => a + g.working, 0);
  const totalVolume = groups.reduce((a, g) => a + g.volume, 0);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await callTool("delete_activity", { id: data.id });
      router.replace("/train");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the session.");
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={justFinished ? "Workout saved" : (data.title ?? "Strength")}
        description={`${justFinished && data.title ? `${data.title}. ` : ""}${fmtDay(data.startedAt)}, ${fmtTime(data.startedAt)}`}
      />

      <div className="flex flex-col gap-6">
        <Card className="flex flex-col gap-5">
          <Stat label="Volume" kind="strength" size="lg" value={fmtVolume(totalVolume)} unit="kg" />
          <div className="grid grid-cols-3 gap-4 border-t-2 border-hairline pt-4">
            <Stat label="Sets" value={totalSets} />
            <Stat label="Time" value={Math.max(0, Math.round((data.durationS ?? 0) / 60))} unit="min" />
            <Stat label="Effort" value={data.rpe ? fmtNum(data.rpe) : "-"} unit={data.rpe ? "/10" : undefined} />
          </div>
        </Card>

        <Card padded={false}>
          <h2 className="sr-only">Exercises</h2>
          {groups.length === 0 ? (
            <p className="p-5 text-ink-muted">No sets were logged in this session.</p>
          ) : (
            <ul>
              {groups.map((g) => {
                const prev = prevBest?.[g.id];
                const cur = g.best?.e1rm;
                const delta =
                  cur != null && prev != null
                    ? cur > prev + 0.05
                      ? { dir: "up" as const, text: `Best estimated 1RM ${fmtNum(cur)} kg, up from ${fmtNum(prev)} kg` }
                      : cur < prev - 0.05
                        ? { dir: "down" as const, text: `Best estimated 1RM ${fmtNum(cur)} kg, last time ${fmtNum(prev)} kg` }
                        : { dir: "flat" as const, text: `Best estimated 1RM ${fmtNum(cur)} kg, same as last time` }
                    : cur != null
                      ? { dir: "flat" as const, text: `Best estimated 1RM ${fmtNum(cur)} kg` }
                      : null;
                const Icon = delta?.dir === "up" ? ArrowUpRight : delta?.dir === "down" ? ArrowDownRight : Minus;
                return (
                  <li key={g.id} className="flex flex-col gap-2 border-t border-hairline p-5 first:border-t-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link
                        href={`/train/exercise/${g.id}`}
                        className="font-display text-lg font-bold underline-offset-4 hover:underline"
                      >
                        {g.name}
                      </Link>
                      <span className="shrink-0 text-sm tabular-nums text-ink-muted">
                        {g.working} {g.working === 1 ? "set" : "sets"}
                      </span>
                    </div>
                    <p className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                      {g.sets.map((s, i) => (
                        <span key={s.id ?? i} className={s.isWarmup ? "text-ink-muted" : undefined}>
                          {fmtSet(s)}
                          {s.isWarmup ? " (warm-up)" : ""}
                        </span>
                      ))}
                    </p>
                    {delta ? (
                      <p className="flex items-center gap-1.5 text-sm text-ink-muted">
                        <Icon className="size-4 shrink-0" aria-hidden />
                        {delta.text}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {data.notes ? (
          <Card>
            <h2 className="label-caps pb-2 text-ink-muted">Notes</h2>
            <p className="max-w-prose whitespace-pre-wrap">{data.notes}</p>
          </Card>
        ) : null}

        <div className="flex flex-col gap-3">
          <Button href="/train" size="lg">
            {justFinished ? "Done" : "Back to Train"}
          </Button>
          {error ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          ) : null}
          {confirm ? (
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setConfirm(false)} disabled={busy}>
                Keep it
              </Button>
              <Button variant="danger" className="flex-1" onClick={remove} loading={busy}>
                Delete session
              </Button>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              Delete session
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
