import { useEffect, useState } from "react";

/** The browser's zone, which iOS Stats reads from the device. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const MINUTE = 60_000;

/**
 * The current time, refreshed every minute, when the tab comes back to the front, and at
 * midnight, so "earned so far" and today's marker stay current without a reload.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, MINUTE);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return now;
}
