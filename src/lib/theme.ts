// Theme preference: system, light, dark, or "schedule" (light between local sunrise and
// sunset, dark otherwise). Stored per device in localStorage.

export type ThemePref = "system" | "light" | "dark" | "schedule";
export const THEME_KEY = "trkr-theme";
export const THEME_EVENT = "trkr:theme";

// Self-contained so it can run inline in <head> before first paint (no imports).
// NOAA-style approximation, good to a few minutes. Location: NEXT_PUBLIC_TRKR_DEFAULT_LAT / _LNG,
// else London (51.5 N, 0.12 W). Inlined at build time so server and client agree.
const coord = (v: string | undefined, fallback: number) => {
  const n = v == null || v.trim() === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const LAT = coord(process.env.NEXT_PUBLIC_TRKR_DEFAULT_LAT, 51.5);
const LNG = coord(process.env.NEXT_PUBLIC_TRKR_DEFAULT_LNG, -0.12);
const resolver = `function trkrResolveTheme(p, now) {
  if (p === "light" || p === "dark") return p;
  if (p !== "schedule") return null;
  var rad = Math.PI / 180, lat = ${LAT}, lng = ${LNG};
  var start = Date.UTC(now.getUTCFullYear(), 0, 0);
  var n = Math.floor((now.getTime() - start) / 864e5);
  var decl = -23.44 * Math.cos(rad * (360 / 365) * (n + 10));
  var b = rad * (360 / 365) * (n - 81);
  var eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  var cosW = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl * rad)) / (Math.cos(lat * rad) * Math.cos(decl * rad));
  var w = Math.acos(Math.max(-1, Math.min(1, cosW))) / rad;
  var noon = 12 - lng / 15 - eot / 60;
  var h = now.getUTCHours() + now.getUTCMinutes() / 60;
  return h >= noon - w / 15 && h < noon + w / 15 ? "light" : "dark";
}`;

export const themeScript = `(function(){try{${resolver}
var p=localStorage.getItem("${THEME_KEY}")||"system";var t=trkrResolveTheme(p,new Date());var r=document.documentElement;
if(t)r.setAttribute("data-theme",t);else r.removeAttribute("data-theme");}catch(e){}})();`;

export const resolveTheme = new Function("p", "now", `${resolver}; return trkrResolveTheme(p, now);`) as (
  p: ThemePref,
  now: Date,
) => "light" | "dark" | null;

export function readThemePref(): ThemePref {
  try {
    return (localStorage.getItem(THEME_KEY) as ThemePref) || "system";
  } catch {
    return "system";
  }
}

type AndroidBridge = { setTheme?: (theme: "light" | "dark") => void };

/** Apply a preference to <html> and the browser chrome colour. */
export function applyTheme(pref: ThemePref) {
  const t = resolveTheme(pref, new Date());
  const root = document.documentElement;
  if (t) root.setAttribute("data-theme", t);
  else root.removeAttribute("data-theme");
  const dark = t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  try {
    (window as unknown as { TrkrAndroid?: AndroidBridge }).TrkrAndroid?.setTheme?.(dark ? "dark" : "light");
  } catch {
    /* the native bridge is optional */
  }
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    if (t) m.setAttribute("content", dark ? "#151411" : "#f0eee9");
  });
}

export function saveThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* private mode: applies for this visit only */
  }
  applyTheme(pref);
  window.dispatchEvent(new CustomEvent(THEME_EVENT));
}
