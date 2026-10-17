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
    // On "system", follow the OS appearance as it changes.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => {
      if (readThemePref() === "system") apply();
    };
    mq.addEventListener("change", onScheme);
    return () => {
      mq.removeEventListener("change", onScheme);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(THEME_EVENT, apply);
    };
  }, []);
  return null;
}
