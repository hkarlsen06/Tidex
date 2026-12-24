import { useEffect, useSyncExternalStore } from "react";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { clockSessionStore, exceedsMaxDuration } from "./session";

/**
 * While clocked in, the tab title shows the time on the clock so another tab can see it. The shell
 * calls it, so it holds on every page. Only clocking in or out renders the caller.
 */
export function useClockTitle() {
  const userId = useViewer().id;
  const startedAt = useSyncExternalStore(clockSessionStore.subscribe, () => clockSessionStore.get(userId)?.startedAt ?? null);
  useEffect(() => {
    if (startedAt === null) return;
    // The open page's title, which a navigation replaces while the clock runs.
    let page = document.title;
    let own: string | null = null;
    const restore = () => {
      if (document.title === own) document.title = page;
    };
    const tick = () => {
      const now = Date.now();
      // Home drops a session this old the next time it opens.
      if (exceedsMaxDuration(startedAt, now)) return restore();
      if (document.title !== own) page = document.title;
      const total = Math.max(0, Math.floor((now - startedAt) / 1000));
      const h = Math.floor(total / 3600);
      const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
      const s = String(total % 60).padStart(2, "0");
      document.title = own = `${h}:${m}:${s} · ${t("dashboard.accessibility.clockedIn")} · Tidex`;
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(timer);
      restore();
    };
  }, [startedAt]);
}
