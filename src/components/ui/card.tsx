import type { ElementType, HTMLAttributes } from "react";
import { cn } from "./cn";
import { ACTIVITY, type ActivityKind } from "./activity";

type CardProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  /** Tint the card with an activity colour. Text stays near-black. */
  accent?: ActivityKind;
  /** Press feedback for cards that are whole-surface links or buttons. */
  interactive?: boolean;
  padded?: boolean;
};

/**
 * Bordered surface with a hard shadow. Never place a Card inside a Card:
 * group inner content with spacing, rules or Chips instead.
 */
export function Card({
  as: Tag = "div",
  accent,
  interactive,
  padded = true,
  className,
  ...rest
}: CardProps) {
  return (
    <Tag
      {...rest}
      className={cn(
        "rounded-card border-2 border-line shadow-nb",
        accent ? `${ACTIVITY[accent].bg} text-on-accent` : "bg-surface text-ink",
        padded && "p-5",
        interactive && "nb-press block cursor-pointer",
        className,
      )}
    />
  );
}
