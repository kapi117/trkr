"use client";

import { Loader2, Undo2 } from "lucide-react";
import { ACTIVITY, cn } from "@/components/ui";
import type { Receipt } from "@/lib/assistant/receipts";

export type UndoStatus = "idle" | "working" | "done" | "failed";

/** Small calm confirmation of a write: icon + words on an accent fill, with an undo link when possible. */
export function ReceiptRow({
  receipt,
  status,
  onUndo,
}: {
  receipt: Receipt;
  status: UndoStatus;
  onUndo: () => void;
}) {
  const Icon = receipt.kind ? ACTIVITY[receipt.kind].icon : null;
  const fill = receipt.kind ? ACTIVITY[receipt.kind].bg : "bg-surface";
  const undone = status === "done";
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span
        className={cn(
          "inline-flex min-h-8 items-center gap-1.5 rounded-pill border-2 border-line px-3 py-1 text-sm font-bold leading-tight text-on-accent",
          fill,
          fill === "bg-surface" && "text-ink",
          undone && "opacity-55 line-through",
        )}
      >
        {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : null}
        {receipt.text}
      </span>
      {receipt.undo && !undone ? (
        <button
          type="button"
          onClick={onUndo}
          disabled={status === "working"}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-pill px-2 text-sm font-bold text-ink underline decoration-2 underline-offset-4 hover:bg-sunken active:bg-sunken disabled:opacity-50"
        >
          {status === "working" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Undo2 className="size-4" aria-hidden />}
          Undo
        </button>
      ) : null}
      {undone ? <span className="text-sm text-ink-muted">Undone</span> : null}
      {status === "failed" ? <span className="text-sm text-danger">Could not undo. Try again.</span> : null}
    </div>
  );
}
