import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { ACTIVITY, type ActivityKind } from "./activity";

type ChipProps = {
  children: ReactNode;
  /** Activity colour with its icon. Colour is never the only cue. */
  kind?: ActivityKind;
  selected?: boolean;
  /** When set, the chip is a toggle button. */
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
  className?: string;
};

/** Small label or toggle. Static chips are 28px tall; toggle chips grow to a 44px target. */
export function Chip({ children, kind, selected, onClick, className }: ChipProps) {
  const Icon = kind ? ACTIVITY[kind].icon : null;
  const fill = kind ? ACTIVITY[kind].bg : selected ? "bg-strength" : "bg-surface";
  const look = cn(
    "inline-flex items-center gap-1.5 rounded-pill border-2 border-line px-3 text-sm font-bold leading-none",
    fill,
    fill === "bg-surface" ? "text-ink" : "text-on-accent",
    className,
  );

  if (!onClick) {
    return (
      <span className={cn(look, "min-h-7")}>
        {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={selected ?? false}
      onClick={onClick}
      className={cn(look, "nb-press nb-press-sm min-h-11 px-4 shadow-nb-sm", selected && "shadow-none")}
    >
      {Icon ? <Icon className="size-4" aria-hidden /> : null}
      {children}
    </button>
  );
}
