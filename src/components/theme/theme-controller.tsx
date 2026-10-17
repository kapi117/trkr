"use client";

import { useEffect } from "react";
import { applyTheme, readThemePref, THEME_EVENT } from "@/lib/theme";

/** Keeps the scheduled theme in step with the sun while the app stays open. */
export function ThemeController() {
  useEffect(() => {
    const apply = () => applyTheme(readThemePref());
    apply();
    const timer = window.setInterval(apply, 5 * 60_000);
    const onVisible = () => document.visibilityState === "visible" && apply();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(THEME_EVENT, apply);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(THEME_EVENT, apply);
    };
  }, []);
  return null;
}
