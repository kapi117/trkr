"use client";

import { Dumbbell } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cn } from "@/components/ui";
import type { ExerciseMediaFields } from "./types";
import { WatchHowButton } from "./watch-how";

const REDUCE = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(REDUCE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );
}

/** The one or two photos of an exercise: library frames first, else an enriched image. */
export function framesOf(m: Pick<ExerciseMediaFields, "images" | "imageUrl">) {
  if (m.images.length) return m.images.slice(0, 2);
  return m.imageUrl ? [m.imageUrl] : [];
}

const frameBox = "relative h-72 w-full overflow-hidden rounded-card border-2 border-line bg-sunken";

function Frame({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} decoding="async" className={cn("absolute inset-0 size-full object-contain p-2", className)} />
  );
}

/** Start and end frames. Cross-fades every 1.2 s; with reduced motion both show side by side. */
function MotionPair({ frames, name }: { frames: string[]; name: string }) {
  const reduce = useReducedMotion();
  const [end, setEnd] = useState(false);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setEnd((e) => !e), 1200);
    return () => clearInterval(t);
  }, [reduce]);

  if (reduce) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {frames.map((src, i) => (
          <div key={src} className="relative h-64 overflow-hidden rounded-card border-2 border-line bg-sunken">
            <Frame src={src} alt={`${name}, ${i === 0 ? "start" : "end"} position`} />
            <span className="label-caps absolute bottom-2 left-2 rounded-pill border-2 border-line bg-surface px-2 py-0.5">
              {i === 0 ? "Start" : "End"}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={frameBox}>
      <Frame src={frames[0]} alt={`${name}, start position`} className={cn("transition-opacity duration-300 ease-[var(--ease-out)]", end && "opacity-0")} />
      <Frame src={frames[1]} alt={`${name}, end position`} className={cn("transition-opacity duration-300 ease-[var(--ease-out)]", !end && "opacity-0")} />
      <span aria-hidden className="label-caps absolute bottom-2 left-2 rounded-pill border-2 border-line bg-surface px-2 py-0.5">
        {end ? "End" : "Start"}
      </span>
    </div>
  );
}

/**
 * Large exercise media: a short clip when there is one, else the alternating start and end
 * photos, else a clean placeholder. Always followed by the Watch how button (prominent when
 * there is nothing to look at).
 */
export function ExerciseMedia({
  name,
  images,
  imageUrl,
  videoUrl,
  mediaCredit,
  watchHow = true,
}: ExerciseMediaFields & { name: string; watchHow?: boolean }) {
  const [videoFailed, setVideoFailed] = useState(false);
  const frames = framesOf({ images, imageUrl });
  const showVideo = Boolean(videoUrl) && !videoFailed;
  const hasMedia = showVideo || frames.length > 0;
  const credited = Boolean(mediaCredit) && (showVideo || (images.length === 0 && Boolean(imageUrl)));

  return (
    <div className="flex flex-col gap-3">
      {showVideo ? (
        <video
          src={videoUrl ?? undefined}
          poster={frames[0]}
          muted
          loop
          playsInline
          controls
          preload="none"
          onError={() => setVideoFailed(true)}
          aria-label={`${name} demonstration`}
          className="max-h-80 w-full rounded-card border-2 border-line bg-sunken"
        />
      ) : frames.length >= 2 ? (
        <MotionPair frames={frames} name={name} />
      ) : frames.length === 1 ? (
        <div className={frameBox}>
          <Frame src={frames[0]} alt={name} />
        </div>
      ) : (
        <div className="grid h-40 w-full place-items-center rounded-card border-2 border-line bg-sunken text-center">
          <div className="flex flex-col items-center gap-2 px-4 text-ink-muted">
            <Dumbbell className="size-8" aria-hidden />
            <p className="text-sm">No photo for this one yet.</p>
          </div>
        </div>
      )}
      {credited ? <p className="text-xs text-ink-muted">Media: {mediaCredit}</p> : null}
      {watchHow ? (
        <WatchHowButton name={name} variant={hasMedia ? "secondary" : "primary"} size={hasMedia ? "sm" : "md"} className="self-start" />
      ) : null}
    </div>
  );
}
