"use client";

import { Activity, ChevronDown, Gauge, StickyNote, Trash2, type LucideIcon } from "lucide-react";
import { Fragment, useId, useState, type ReactNode, type SelectHTMLAttributes } from "react";
import { ACTIVITY, Button, Sheet, cn, type ActivityKind } from "@/components/ui";

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "onChange"> & {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
};

/** Native select styled like Input. 16px text, 48px tall, persistent label. */
export function SelectField({ label, hint, value, onChange, options, className, ...rest }: SelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="label-caps text-ink">
        {label}
      </label>
      <div className="relative">
        <select
          {...rest}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            "min-h-12 w-full appearance-none rounded-md border-2 border-line bg-surface py-0 pr-11 pl-4 text-base text-ink shadow-nb-sm focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--canvas),0_0_0_6px_var(--focus)]",
            className,
          )}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2" aria-hidden />
      </div>
      {hint ? <p className="text-sm text-ink-muted">{hint}</p> : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm font-medium text-danger">
      {message}
    </p>
  );
}

/** Two-step delete: first tap arms it, second confirms. */
export function DeleteButton({ onConfirm, busy, label = "Delete" }: { onConfirm: () => void; busy?: boolean; label?: string }) {
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <Button variant="ghost" onClick={() => setArmed(true)} disabled={busy}>
        <Trash2 className="size-5" aria-hidden />
        {label}
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Button variant="danger" onClick={onConfirm} loading={busy}>
        Confirm delete
      </Button>
      <Button variant="ghost" onClick={() => setArmed(false)} disabled={busy}>
        Keep
      </Button>
    </div>
  );
}

/**
 * Sheet whose content mounts fresh each time it opens, so form state resets and
 * `new Date()` defaults never run during server render.
 */
export function FormSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const [wasOpen, setWasOpen] = useState(false);
  const [gen, setGen] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setGen((g) => g + 1);
  }
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {gen > 0 ? <Fragment key={gen}>{children}</Fragment> : null}
    </Sheet>
  );
}

/** Round icon marker for a timeline row. Colour comes with the icon, never alone. */
export function KindMark({
  kind,
  icon,
  fallback = "note",
  className,
}: {
  kind?: ActivityKind;
  /** Explicit icon for kinds without an activity colour, e.g. custom trackers. */
  icon?: LucideIcon;
  fallback?: "note" | "metric" | "activity";
  className?: string;
}) {
  const Icon = icon ??
    (kind ? ACTIVITY[kind].icon : fallback === "metric" ? Gauge : fallback === "activity" ? Activity : StickyNote);
  return (
    <span
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-pill border-2 border-line",
        kind ? `${ACTIVITY[kind].bg} text-on-accent` : "bg-surface text-ink",
        className,
      )}
    >
      <Icon className="size-5" aria-hidden />
    </span>
  );
}
