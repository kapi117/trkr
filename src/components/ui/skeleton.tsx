import { cn } from "./cn";

type SkeletonProps = { className?: string };

/** Loading placeholder shaped like the content it stands in for. */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden
      className={cn("skeleton rounded-md border-2 border-hairline bg-sunken", className)}
    />
  );
}
