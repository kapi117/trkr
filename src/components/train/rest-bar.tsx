"use client";

import { fmtClockS } from "./format";
import type { RestTimer } from "./use-rest-timer";

/** Sticky rest countdown above the mobile tab bar. A thin ink strip drains as time passes. */
export function RestBar({ timer }: { timer: RestTimer }) {
  if (!timer.active) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-40 px-3 pb-3 md:bottom-0 md:left-60 md:px-10 md:pb-6">
      <div
        role="timer"
        aria-live="off"
        aria-label={timer.done ? "Rest over" : `Rest, ${fmtClockS(timer.remainingS)} left`}
        className="pointer-events-auto relative mx-auto flex max-w-4xl items-center gap-3 overflow-hidden rounded-card border-2 border-line bg-strength p-2 pl-4 pb-3 text-on-accent shadow-nb"
      >
        <div
          aria-hidden
          className="absolute bottom-0 left-0 h-1.5 bg-on-accent transition-[width] duration-300 ease-linear motion-reduce:transition-none"
          style={{ width: timer.done ? "100%" : `${timer.ratio * 100}%` }}
        />
        <div className="relative min-w-0 flex-1">
          <p className="label-caps truncate">{timer.done ? "Rest over" : "Rest"}</p>
          <p className="font-display text-2xl font-extrabold leading-none tabular-nums">
            {timer.done ? "Go" : fmtClockS(timer.remainingS)}
          </p>
        </div>
        {!timer.done ? (
          <button
            type="button"
            onClick={() => timer.addTime(15)}
            className="nb-press nb-press-sm relative min-h-12 text-ink min-w-16 rounded-pill border-2 border-line bg-surface px-4 font-display font-bold shadow-nb-sm"
          >
            +15s
          </button>
        ) : null}
        <button
          type="button"
          onClick={timer.stop}
          className="nb-press nb-press-sm relative min-h-12 text-ink min-w-20 rounded-pill border-2 border-line bg-surface px-4 font-display font-bold shadow-nb-sm"
        >
          {timer.done ? "Dismiss" : "Skip"}
        </button>
      </div>
    </div>
  );
}
