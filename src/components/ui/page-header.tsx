import type { ReactNode } from "react";
import { cn } from "./cn";

type PageHeaderProps = {
  title: string;
  /** Optional line under the title. */
  description?: string;
  /** Right-aligned actions, e.g. a Button. */
  actions?: ReactNode;
  className?: string;
};

/** Page title row. The title is the first thing on the page: no label above it. */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <header className={cn("flex items-end justify-between gap-4 pb-6 pt-2 md:pt-6", className)}>
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
