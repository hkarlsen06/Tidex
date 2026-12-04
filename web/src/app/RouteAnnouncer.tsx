import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useGate } from "./gate";
import { TABS } from "./tabs";

const APP = "Tidex";
/** A screen's heading can arrive after the route does, so the title waits this long for one. */
const HEADING_WAIT_MS = 1500;

const headingOf = () => {
  const heading = document.querySelector<HTMLElement>("main h1");
  return (heading?.getAttribute("aria-label") ?? heading?.textContent ?? "").trim();
};

/** The tab whose path the route sits under, for screens that have no heading of their own. */
function tabTitle(pathname: string) {
  const tab = TABS.filter((x) => x.to !== "/").find((x) => pathname === x.to || pathname.startsWith(`${x.to}/`));
  return tab && tab.id !== "profile" ? t(tab.label) : pathname === "/" ? t("tabs.home") : "";
}

/**
 * Keeps the browser tab's title on the open screen and announces each page change to screen
 * readers, which a single-page app does not do by itself (iOS gets both from NavigationStack).
 */
export function RouteAnnouncer() {
  const pathname = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).pathname });
  // A screen replaces the splash or a gate screen without the path changing.
  const screen = useGate().gate.kind;
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const started = Date.now();
    const apply = (name: string) => {
      document.title = name ? `${name} · ${APP}` : APP;
      if (alive) setAnnouncement(name);
    };
    const look = () => {
      const heading = headingOf();
      if (heading) return apply(heading);
      if (Date.now() - started >= HEADING_WAIT_MS) return apply(tabTitle(pathname));
      timer = window.setTimeout(look, 100);
    };
    look();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [pathname, screen]);

  return (
    <div role="status" aria-live="polite" aria-atomic className="sr-only" data-testid="route-announcer">
      {announcement}
    </div>
  );
}
