import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";
import { ACTIVITY, type ActivityKind } from "./activity";

type StatProps = {
  label: string;
  value: ReactNode;
  unit?: string;
  /** Short comparison text, e.g. "+0.4 h vs last week". Neutral: no good or bad colouring. */
  delta?: string;
  deltaDirection?: "up" | "down" | "flat";
  /** Small icon-and-colour cue for the activity this number belongs to. */
  kind?: ActivityKind;
  size?: "md" | "lg";
  className?: string;
};

const DeltaIcon = { up: ArrowUpRight, down: ArrowDownRight, flat: Minus } as const;

/** A big number with a small tracked label. Not a card; place it on a Card or the canvas. */
export function Stat({
  label,
  value,
  unit,
  delta,
  deltaDirection = "flat",
  kind,
  size = "md",
  className,
}: StatProps) {
  const Delta = DeltaIcon[deltaDirection];
  const KindIcon = kind ? ACTIVITY[kind].icon : null;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <p className="label-caps flex items-center gap-1.5 text-ink-muted">
        {KindIcon && kind ? (
          <span
            className={cn(
              "grid size-5 place-items-center rounded-pill border-2 border-line text-on-accent",
              ACTIVITY[kind].bg,
            )}
          >
            <KindIcon className="size-3" aria-hidden />
          </span>
        ) : null}
        <span className="truncate">{label}</span>
      </p>
      <p
        className={cn(
          "font-display font-extrabold tracking-tight tabular-nums",
          size === "lg" ? "text-stat" : "text-3xl",
        )}
        style={{ fontVariantNumeric: "tabular-nums lining-nums" }}
      >
        {value}
        {unit ? <span className="ml-1 text-base font-bold text-ink-muted">{unit}</span> : null}
      </p>
      {delta ? (
        <p className="flex items-center gap-1 text-sm font-medium text-ink-muted">
          <Delta className="size-4" aria-hidden />
          {delta}
        </p>
      ) : null}
    </div>
  );
}
