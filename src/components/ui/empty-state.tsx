import type { ReactNode } from "react";
import { cn } from "./cn";
import { ACTIVITY, type ActivityKind } from "./activity";

type EmptyStateProps = {
  title: string;
  /** One calm sentence that says what goes here and how it gets filled. */
  description?: string;
  kind?: ActivityKind;
  action?: ReactNode;
  className?: string;
};

/** First-use and no-results state. Explains, never scolds. */
export function EmptyState({ title, description, kind, action, className }: EmptyStateProps) {
  const Icon = kind ? ACTIVITY[kind].icon : null;
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 rounded-card border-2 border-dashed border-line p-6",
        className,
      )}
    >
      {Icon && kind ? (
        <span className={cn("grid size-11 place-items-center rounded-pill border-2 border-line text-on-accent", ACTIVITY[kind].bg)}>
          <Icon className="size-5" aria-hidden />
        </span>
      ) : null}
      <p className="font-display text-xl font-bold tracking-tight">{title}</p>
      {description ? <p className="max-w-prose text-ink-muted">{description}</p> : null}
      {action}
    </div>
  );
}
