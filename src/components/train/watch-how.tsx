import { Play } from "lucide-react";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui";
import { watchHowHref } from "./links";

/** Opens a YouTube form-video search in a new tab (the Android app hands it to the browser). */
export function WatchHowButton({
  name,
  variant = "secondary",
  size = "sm",
  className,
}: {
  name: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return (
    <Button
      href={watchHowHref(name)}
      target="_blank"
      rel="noopener noreferrer"
      variant={variant}
      size={size}
      className={className}
      prefetch={false}
    >
      <Play className="size-4" aria-hidden />
      Watch how
      <span className="sr-only">, opens a video search for {name} in a new tab</span>
    </Button>
  );
}
