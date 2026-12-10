import { useAuth } from "@clerk/react";
import { type AnyRouteMatch, Outlet, trimPathRight, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { UserSettings } from "@/data/settings";
import { useGate } from "./gate";
import { AcceptTerms } from "./screens/AcceptTerms";
import { Maintenance } from "./screens/Maintenance";
import { SessionUnavailable } from "./screens/SessionUnavailable";
import { Splash } from "./screens/Splash";
import { preAuth } from "@/features/onboarding/storage";
import { destination } from "./storage";
import { startupPath } from "./tabs";

type Zone = "app" | "auth" | "onboarding" | "public";

function zoneOf(matches: AnyRouteMatch[]): Zone {
  const ids = matches.map((m) => m.routeId as string);
  if (ids.some((id) => id.startsWith("/_app"))) return "app";
  if (ids.some((id) => id.startsWith("/_auth"))) return "auth";
  if (ids.includes("/onboarding")) return "onboarding";
  // Welcome and the demo are signed-out screens: a signed-in visitor is moved on like from Log in.
  if (ids.includes("/welcome")) return "auth";
  return "public";
}

/**
 * The rendered route: its zone (from the pathless layout) and its href, both from the rendered
 * matches. Neither router location tracks them: the pending one moves before the matches do, and
 * the resolved one after, or never on a first load that a redirect cuts short.
 */
function useRoute(): { zone: Zone; href: string } {
  const { stringifySearch } = useRouter().options;
  return useRouterState({
    select: (s) => {
      const leaf = s.matches.at(-1);
      const href = leaf ? trimPathRight(leaf.pathname) + stringifySearch(leaf.search) : "/";
      return { zone: zoneOf(s.matches), href };
    },
    structuralSharing: true,
  });
}

/** Sends the visitor elsewhere, remembering where they were going when `from` is set (ROUTE-10). */
function Redirect({ to, from, owner }: { to: "/sign-in" | "/welcome" | "/onboarding"; from?: string; owner?: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (from) destination.save(from, owner ?? null);
    void navigate({ to, replace: true });
  }, [to, from, owner, navigate]);
  return <Splash />;
}

// The Clerk session the app was last entered with, and where that entry goes.
let entry: { sessionId: string; viewerId: string; target: string | null } | null = null;

/**
 * The first app screen of a session: the saved destination, else the startup tab when the
 * person arrives at Home or comes from sign-in or onboarding. Later visits to "/" stay on Home.
 */
function EnterApp({ zone, href, settings, viewerId }: { zone: Zone; href: string; settings: UserSettings | null; viewerId: string }) {
  const { sessionId } = useAuth();
  const navigate = useNavigate();
  const [ready, setReady] = useState(() => entry?.sessionId === sessionId && entry?.viewerId === viewerId && zone === "app");

  useEffect(() => {
    if (!sessionId) return;
    if (entry?.sessionId !== sessionId) {
      const saved = destination.take(viewerId);
      entry = { sessionId, viewerId, target: saved ?? (zone !== "app" || href === "/" ? startupPath(settings) : null) };
    } else if (entry.viewerId !== viewerId) {
      // Impersonation started or ended, here or elsewhere: the other account's URL means nothing in this one.
      entry.viewerId = viewerId;
      entry.target = "/";
    }
    if (zone !== "app") {
      const target = entry.target && entry.target !== href ? entry.target : startupPath(settings);
      void navigate({ href: target, replace: true });
      return;
    }
    const target = entry.target;
    entry.target = null;
    if (target && target !== href) void navigate({ href: target, replace: true });
    else setReady(true);
  }, [sessionId, zone, href, settings, navigate]);

  return ready && zone === "app" ? <Outlet /> : <Splash />;
}

/** RootView: picks the screen for the session state, and keeps routes inside their zone. */
export function Guard() {
  const { gate } = useGate();
  const { zone, href } = useRoute();

  if (gate.kind === "maintenance") return <Maintenance message={gate.message} />;
  if (zone === "public") {
    return (
      <main id="main">
        <Outlet />
      </main>
    );
  }
  switch (gate.kind) {
    case "loading":
      return <Splash />;
    case "sessionUnavailable":
      return <SessionUnavailable />;
    case "terms":
      return <AcceptTerms isUpdate={gate.isUpdate} />;
    case "unauthenticated":
      if (zone === "auth") return <Outlet />;
      // A first visit to the app's own address lands on Welcome; once it is passed, and for deep links, Log in.
      // A session that ended in the app (revoked, expired or signed out) keeps its place for its own user.
      return (
        <Redirect
          to={href === "/" && !preAuth.isDone() ? "/welcome" : "/sign-in"}
          from={zone === "app" ? href : undefined}
          owner={entry?.viewerId}
        />
      );
    case "onboarding":
      return zone === "onboarding" ? <Outlet /> : <Redirect to="/onboarding" from={zone === "app" ? href : undefined} />;
    case "app":
      // Keyed by user, so starting or stopping impersonation drops every screen's state.
      return <EnterApp key={gate.viewer.id} zone={zone} href={href} settings={gate.settings} viewerId={gate.viewer.id} />;
  }
}
