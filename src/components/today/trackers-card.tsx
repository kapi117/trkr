"use client";

import Link from "next/link";
import { Card } from "@/components/ui";
import { QuickLog } from "@/components/track/quick-log";
import type { TrackerRow } from "@/components/track/types";

/** Compact quick-log buttons for active trackers. With none, one quiet line instead of a card. */
export function TrackersCard({ trackers, tz, onChanged }: { trackers: TrackerRow[]; tz: string; onChanged: () => void }) {
  if (trackers.length === 0) {
    return (
      <p className="text-sm text-ink-muted">
        Track anything: ask the assistant, e.g. &lsquo;track my reading&rsquo;.{" "}
        <Link href="/track" className="font-bold text-ink underline underline-offset-4">
          Open Track
        </Link>
      </p>
    );
  }
  return (
    <Card aria-labelledby="trackers-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="trackers-h" className="font-display text-xl font-extrabold tracking-tight">
          Trackers
        </h2>
        <Link href="/track" className="inline-flex min-h-12 items-center font-bold underline underline-offset-4">
          Open Track
        </Link>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3">
        {trackers.map((t) => (
          <QuickLog key={t.id} tracker={t} tz={tz} layout="chip" onChanged={onChanged} />
        ))}
      </div>
    </Card>
  );
}
