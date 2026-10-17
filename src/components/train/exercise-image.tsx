import { Dumbbell } from "lucide-react";
import { cn } from "@/components/ui";

/**
 * Remote thumbnail with reserved space. Plain img: next/image has no remote patterns here.
 * The photos are portrait with the equipment low in the frame, so they are contained, not
 * cropped: the bar and plates always stay in view.
 */
export function ExerciseImage({
  src,
  alt,
  className,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-md border-2 border-line bg-sunken",
        className ?? "size-16",
      )}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" decoding="async" className="size-full object-contain" />
      ) : (
        <Dumbbell className="size-5 text-ink-muted" aria-hidden />
      )}
    </span>
  );
}
