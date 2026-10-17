"use client";

import { useEffect } from "react";

/** Run `refresh` on focus, tab return, the assistant's data-changed event, and a slow poll. */
export function useRefresh(refresh: () => void) {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    window.addEventListener("trkr:data-changed", refresh);
    const timer = window.setInterval(onVisible, 10 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("trkr:data-changed", refresh);
      window.clearInterval(timer);
    };
  }, [refresh]);
}
