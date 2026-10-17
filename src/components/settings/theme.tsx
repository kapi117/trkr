"use client";

import { useSyncExternalStore } from "react";
import { Card, SegmentedControl } from "@/components/ui";
import { readThemePref, saveThemePref, THEME_EVENT, type ThemePref } from "@/lib/theme";

const subscribe = (cb: () => void) => {
  window.addEventListener(THEME_EVENT, cb);
  return () => window.removeEventListener(THEME_EVENT, cb);
};

const OPTIONS: { value: ThemePref; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "schedule", label: "Auto" },
];

export function ThemeSettings() {
  // Reads the saved choice on the client, "system" during server render
  const pref = useSyncExternalStore(subscribe, readThemePref, () => "system" as ThemePref);

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-display text-xl font-bold">Appearance</h2>
      <SegmentedControl
        aria-label="Theme"
        options={OPTIONS}
        value={pref}
        onChange={(v: ThemePref) => {
          saveThemePref(v);
        }}
      />
      <p className="text-sm text-ink-muted">
        {pref === "schedule"
          ? "Auto: light from sunrise to sunset in London, dark the rest of the time."
          : pref === "system"
            ? "Follows your phone's setting."
            : "Saved on this device."}
      </p>
    </Card>
  );
}
