"use client";

import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { ACTIVITY, Button, Card, Skeleton, cn, toActivityKind } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { capitalize, formatShortDate, shiftDay } from "@/components/log/format";
import type { WeeklyReview } from "@/lib/tools/brief";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const typeLabel = (t: string) => {
  const k = toActivityKind(t);
  return k ? ACTIVITY[k].label : capitalize(t);
};

/**
 * Planned vs done, totals, goals, best moments and what to try next. Neutral
 * wording throughout: a planned session that did not happen is "Not done", and
 * the days still ahead are "Planned". Nothing is scored.
 */
export function WeeklyReviewSection({ currentWeek }: { currentWeek: string }) {
  const [weekStart, setWeekStart] = useState(currentWeek);
  const [review, setReview] = useState<WeeklyReview | null>(null);
  const [failure, setFailure] = useState<{ week: string; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    callTool<WeeklyReview>("weekly_review", { weekStart })
      .then((r) => {
        if (!cancelled) setReview(r);
      })
      .catch((e) => {
        if (!cancelled) setFailure({ week: weekStart, message: e instanceof Error ? e.message : "Could not load the review." });
      });
    return () => {
      cancelled = true;
    };
  }, [weekStart]);

  const error = failure?.week === weekStart ? failure.message : null;
  const loading = !error && review?.weekStart !== weekStart;

  const isCurrent = weekStart >= currentWeek;
  const lines = review?.text.split("\n").filter((l) => !l.startsWith("Next:")) ?? [];

  return (
    <section aria-labelledby="review-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="review-h" className="font-display text-2xl font-extrabold tracking-tight">
          Weekly review
        </h2>
        <div className="flex gap-2">
          <Button variant="secondary" size="icon" aria-label="Previous week" onClick={() => setWeekStart(shiftDay(weekStart, -7))} disabled={loading}>
            <ChevronLeft className="size-6" aria-hidden />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Next week" onClick={() => setWeekStart(shiftDay(weekStart, 7))} disabled={loading || isCurrent}>
            <ChevronRight className="size-6" aria-hidden />
          </Button>
        </div>
      </div>
      <p className="mt-1 text-ink-muted">
        {formatShortDate(weekStart)} to {formatShortDate(shiftDay(weekStart, 6))}
        {isCurrent ? ", so far" : ""}. Planned against done, with a couple of ideas for what comes next.
      </p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}

      {!review ? (
        error ? null : <Skeleton className="mt-4 h-72" />
      ) : (
        <Card className={cn("mt-4 flex flex-col gap-6", loading && "opacity-60")} aria-busy={loading}>
          <ul className="flex flex-col gap-2">
            {lines.map((l) => (
              <li key={l} className="max-w-prose leading-6">
                {l}
              </li>
            ))}
          </ul>

          <div className="border-t-2 border-hairline pt-6">
            <h3 className="font-display text-lg font-extrabold">Plan and what happened</h3>
            <ul className="mt-2 divide-y divide-hairline">
              {review.days.map((d) => (
                <li key={d.date} className="flex gap-3 py-3">
                  <p className={cn("w-12 shrink-0 text-sm font-bold", d.isToday && "underline underline-offset-4")}>{WEEKDAYS[d.weekday]}</p>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    {d.items.map((it) => (
                      <p key={it.id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate font-medium">
                          {it.title}
                          <span className="text-ink-muted"> · {typeLabel(it.type)}</span>
                        </span>
                        {it.status === "done" ? (
                          <span className="inline-flex shrink-0 items-center gap-1 font-bold">
                            <Check className="size-4" aria-hidden />
                            Done
                          </span>
                        ) : (
                          <span className="shrink-0 text-ink-muted">{it.status === "upcoming" ? "Planned" : "Not done"}</span>
                        )}
                      </p>
                    ))}
                    {d.extras.map((x) => (
                      <p key={x.id} className="text-sm text-ink-muted">
                        Also: {x.title || typeLabel(x.type)}
                        {x.minutes ? `, ${x.minutes} min` : ""}
                      </p>
                    ))}
                    {!d.items.length && !d.extras.length ? <p className="text-sm text-ink-muted">Nothing planned</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {review.goals.met.length || review.goals.notMet.length ? (
            <div className="border-t-2 border-hairline pt-6">
              <h3 className="font-display text-lg font-extrabold">Goals</h3>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {review.goals.met.map((g) => (
                  <li key={g.id} className="flex items-center gap-2 font-medium">
                    <Check className="size-4 shrink-0" aria-hidden />
                    {g.title}: met
                  </li>
                ))}
                {review.goals.notMet.map((g) => (
                  <li key={g.id} className="text-ink-muted">
                    {g.title}: {g.current == null ? "no data" : `${Math.round(g.current * 10) / 10} of ${g.target}${g.unit ? ` ${g.unit}` : ""}`}
                    {review.goals.inProgress ? ", still open" : ", not met"}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {review.moments.length ? (
            <div className="border-t-2 border-hairline pt-6">
              <h3 className="font-display text-lg font-extrabold">Best moments</h3>
              <dl className="mt-2 flex flex-col gap-2">
                {review.moments.map((m) => (
                  <div key={m.kind} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt className="text-sm font-bold">{m.label}</dt>
                    <dd className="text-sm text-ink-muted">{m.detail}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className="border-t-2 border-hairline pt-6">
            <h3 className="font-display text-lg font-extrabold">{review.complete ? "For next week" : "Worth a look"}</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {review.suggestions.map((s) => (
                <li key={s} className="max-w-prose leading-6">
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}
    </section>
  );
}
