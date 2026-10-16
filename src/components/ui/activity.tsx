import {
  Apple,
  Bike,
  Dumbbell,
  Footprints,
  Moon,
  Mountain,
  type LucideIcon,
} from "lucide-react";

export type ActivityKind = "strength" | "climb" | "run" | "ride" | "sleep" | "nutrition";

export const ACTIVITY: Record<
  ActivityKind,
  { label: string; icon: LucideIcon; bg: string; token: string }
> = {
  strength: { label: "Strength", icon: Dumbbell, bg: "bg-strength", token: "var(--strength)" },
  climb: { label: "Climb", icon: Mountain, bg: "bg-climb", token: "var(--climb)" },
  run: { label: "Run", icon: Footprints, bg: "bg-run", token: "var(--run)" },
  ride: { label: "Ride", icon: Bike, bg: "bg-ride", token: "var(--ride)" },
  sleep: { label: "Sleep", icon: Moon, bg: "bg-sleep", token: "var(--sleep)" },
  nutrition: { label: "Nutrition", icon: Apple, bg: "bg-nutrition", token: "var(--nutrition)" },
};

export const ACTIVITY_KINDS = Object.keys(ACTIVITY) as ActivityKind[];

/** Resolve a free-form activity type string (from the API) to a known kind, if any. */
export function toActivityKind(type: string | null | undefined): ActivityKind | undefined {
  if (!type) return undefined;
  const t = type.toLowerCase();
  if (t in ACTIVITY) return t as ActivityKind;
  if (/(bould|climb)/.test(t)) return "climb";
  if (/(run|jog)/.test(t)) return "run";
  if (/(ride|cycl|bike)/.test(t)) return "ride";
  if (/(gym|lift|strength|weight)/.test(t)) return "strength";
  if (/(sleep)/.test(t)) return "sleep";
  if (/(meal|food|nutri)/.test(t)) return "nutrition";
  return undefined;
}
