// Fallback location when no Home is saved yet (Settings > Places): weather, and the area
// that place search is biased to. London unless TRKR_DEFAULT_LAT / TRKR_DEFAULT_LNG /
// TRKR_DEFAULT_LABEL are set (NEXT_PUBLIC_ variants are accepted too).

function num(v: string | undefined, fallback: number) {
  const n = v == null || v.trim() === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const env = (name: string) => process.env[`TRKR_${name}`] || process.env[`NEXT_PUBLIC_TRKR_${name}`];

const custom = !!(env("DEFAULT_LAT") || env("DEFAULT_LNG"));

export const DEFAULT_PLACE = {
  lat: num(env("DEFAULT_LAT"), 51.5074),
  lng: num(env("DEFAULT_LNG"), -0.1278),
  label: env("DEFAULT_LABEL") || (custom ? "Default location" : "London"),
};

/**
 * Nominatim search bias. Defaults to Great Britain and a box around London when no custom
 * default place is set; with a custom place, a box of about 50 km around it and no country filter.
 * TRKR_GEOCODE_COUNTRIES (e.g. "gb,ie") and TRKR_GEOCODE_VIEWBOX ("lng1,lat1,lng2,lat2") override;
 * set either to an empty string to turn that part of the bias off.
 */
export const GEOCODE_BIAS = {
  countrycodes: process.env.TRKR_GEOCODE_COUNTRIES ?? (custom ? "" : "gb"),
  viewbox:
    process.env.TRKR_GEOCODE_VIEWBOX ??
    (custom
      ? [DEFAULT_PLACE.lng - 0.5, DEFAULT_PLACE.lat + 0.25, DEFAULT_PLACE.lng + 0.5, DEFAULT_PLACE.lat - 0.25].map((n) => n.toFixed(2)).join(",")
      : "-0.6,51.75,0.35,51.25"),
};
