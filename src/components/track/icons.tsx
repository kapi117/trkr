import { createElement } from "react";
import {
  Activity,
  BookOpen,
  Brain,
  CircleCheck,
  Coffee,
  Droplet,
  Gauge,
  Hash,
  Heart,
  Leaf,
  Pill,
  Smile,
  StickyNote,
  Sun,
  Timer,
  Wind,
  type LucideIcon,
} from "lucide-react";
import type { TrackerKind } from "./types";

const BY_NAME: Record<string, LucideIcon> = {
  "book-open": BookOpen,
  book: BookOpen,
  brain: Brain,
  droplet: Droplet,
  droplets: Droplet,
  coffee: Coffee,
  pill: Pill,
  heart: Heart,
  smile: Smile,
  leaf: Leaf,
  sun: Sun,
  wind: Wind,
  activity: Activity,
  timer: Timer,
  gauge: Gauge,
};

const BY_KIND: Record<TrackerKind, LucideIcon> = {
  count: Hash,
  duration: Timer,
  scale: Gauge,
  boolean: CircleCheck,
  number: Hash,
  text: StickyNote,
};

/** Curated subset of lucide icons (a full icon map would bloat the bundle). Falls back by kind. */
export function trackerIcon(icon: string | null | undefined, kind: TrackerKind): LucideIcon {
  return (icon && BY_NAME[icon.toLowerCase()]) || BY_KIND[kind];
}

/** Renders a tracker's icon. Use this in JSX instead of calling trackerIcon during render. */
export function TrackerGlyph({ icon, kind, className }: { icon: string | null | undefined; kind: TrackerKind; className?: string }) {
  return createElement(trackerIcon(icon, kind), { className, "aria-hidden": true });
}
