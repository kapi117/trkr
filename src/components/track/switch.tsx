"use client";

import { cn } from "@/components/ui";

/** On/off toggle. The row is 48px tall; the visible track is 28px. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="grid min-h-12 min-w-14 shrink-0 place-items-center disabled:opacity-45"
    >
      <span
        className={cn(
          "relative h-8 w-14 rounded-pill border-2 border-line transition-colors duration-150",
          checked ? "bg-strength" : "bg-surface",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-6 rounded-pill border-2 border-line bg-surface transition-[left] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none",
            checked ? "left-[calc(100%-1.625rem)]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}
