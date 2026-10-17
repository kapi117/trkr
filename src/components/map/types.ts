export type MapPoint = {
  at: string;
  lat: number;
  lng: number;
  accuracyM?: number | null;
  speedKmh?: number | null;
  mode?: "moving" | "idle" | null;
};

export type MapMovement = {
  id: string;
  type: string;
  title: string | null;
  startedAt: string;
  endedAt: string | null;
  distanceM: number | null;
};

type LatLng = { lat: number; lng: number };

/** Output of the location_history tool. */
export type LocationDay = {
  date: string;
  points: MapPoint[];
  pointCount: number;
  distanceKm: number;
  minutesAtHome: number | null;
  minutesAtOffice: number | null;
  home: LatLng | null;
  office: LatLng | null;
  movement: MapMovement[];
};

/** Colour for a movement type. Walks and hikes share the run orange (see DESIGN.md). Hex, not var(), because SVG attributes cannot resolve custom properties. */
export const MOVE_COLOR = { ride: "#6EC1F1", run: "#FF9A3D" } as const;

export function moveKind(type: string): "ride" | "run" {
  return type === "ride" ? "ride" : "run";
}

export function moveLabel(type: string) {
  return type === "ride" ? "Ride" : type === "run" ? "Run" : type === "hike" ? "Hike" : "Walk";
}
