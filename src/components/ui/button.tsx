import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "md" | "lg" | "sm" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-pill font-display font-bold leading-none whitespace-nowrap select-none disabled:cursor-not-allowed disabled:opacity-45";

const variants: Record<ButtonVariant, string> = {
  primary:
    "nb-press border-2 border-line bg-strength text-on-accent shadow-nb hover:bg-[color-mix(in_oklab,var(--strength),white_30%)]",
  secondary:
    "nb-press border-2 border-line bg-surface text-ink shadow-nb hover:bg-sunken",
  danger:
    "nb-press border-2 border-line bg-danger-fill text-on-accent shadow-nb hover:brightness-95",
  ghost: "border-2 border-transparent text-ink hover:bg-sunken active:bg-sunken",
};

const sizes: Record<ButtonSize, string> = {
  lg: "min-h-14 px-7 text-lg",
  md: "min-h-12 px-5 text-base",
  sm: "min-h-10 px-4 text-sm",
  icon: "size-12 p-0",
};

type CommonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children?: ReactNode;
};

type ButtonProps = CommonProps & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type LinkProps = CommonProps & Omit<ComponentProps<typeof Link>, "children"> & { href: string };

/**
 * Chunky pill button. Pressed state collapses the hard shadow.
 * Pass `href` to render a link with the same look.
 */
export function Button(props: ButtonProps | LinkProps) {
  const { variant = "primary", size = "md", loading, children, className, ...rest } = props;
  const cls = cn(base, variants[variant], sizes[size], className);
  const content = (
    <>
      {loading ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
      {children}
    </>
  );

  if ("href" in rest && rest.href !== undefined) {
    const linkProps = rest as Omit<LinkProps, keyof CommonProps | "className">;
    return (
      <Link {...linkProps} className={cls}>
        {content}
      </Link>
    );
  }
  const { type = "button", disabled, ...btn } = rest as ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button
      {...btn}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cls}
    >
      {content}
    </button>
  );
}
