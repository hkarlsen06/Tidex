import { useAuth } from "@clerk/react";
import { api } from "@convex/_generated/api";
import { useAction, useConvex, useConvexAuth, useMutation, useQuery } from "convex/react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { currentLanguage } from "@/i18n";
import { errorCode } from "@/data/errors";
import { prewarmLists } from "@/data/reads";
import { authDraft } from "@/features/auth/draft";
import { type UserSettings, useUserSettings } from "@/data/settings";
import { toViewer, type Viewer, ViewerContext } from "@/data/viewer";
import { authRetry, useAuthAttempt } from "./authRetry";
import { useSessionEndCleanup } from "./session";
import { sentLocale, signupTerms } from "./storage";
import { fetchMaintenance, type Maintenance, maintenanceText } from "./maintenance";
import { FALLBACK_REFERENCE, fetchTermsReference, needsAcceptance } from "./terms";

/** RootView's state machine (ROUTE-01), in priority order. */
export type Gate =
  | { kind: "loading" }
  | { kind: "maintenance"; message: string | null }
  | { kind: "unauthenticated" }
  | { kind: "sessionUnavailable"; reason: string | null }
  | { kind: "terms"; viewer: Viewer; isUpdate: boolean }
  | { kind: "onboarding"; viewer: Viewer; settings: UserSettings | null }
  | { kind: "app"; viewer: Viewer; settings: UserSettings | null };

type GateValue = { gate: Gate; retry: () => void; recheckMaintenance: () => Promise<void> };
const GateContext = createContext<GateValue | null>(null);

export function useGate(): GateValue {
  const value = useContext(GateContext);
  if (!value) throw new Error("useGate() outside GateProvider");
  return value;
}

const LOADING_CAP_MS = 15_000;

type Lookup = { sessionId: string; status: "running" | "found" | "missing"; reason: string | null };
type TermsCheck = { status: "pending" } | { status: "ok"; reference: number } | { status: "unreachable" };

/** The live terms reference. Refetches on focus and when the network returns, like AppCoordinator's recheck. */
function useTermsReference(enabled: boolean): TermsCheck {
  const [check, setCheck] = useState<TermsCheck>({ status: "pending" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const run = () =>
      fetchTermsReference().then((reference) => {
        if (alive) setCheck(reference === null ? { status: "unreachable" } : { status: "ok", reference });
      });
    run();
    window.addEventListener("focus", run);
    window.addEventListener("online", run);
    return () => {
      alive = false;
      window.removeEventListener("focus", run);
      window.removeEventListener("online", run);
    };
  }, [enabled]);
  return check;
}

const MAINTENANCE_POLL_MS = 60_000;

/**
 * tidex.no/app-config.json's maintenance switch and message, checked at launch, on focus and every minute,
 * so a tab left open gets out of the maintenance screen (RootView polls the same way). A check
 * that fails keeps the last answer: an outage of tidex.no never locks anyone out, and one
 * failed poll during maintenance doesn't open an app whose backend is down.
 */
function useMaintenance(): { maintenance: Maintenance; refresh: () => Promise<void> } {
  const [maintenance, setMaintenance] = useState<Maintenance>(null);
  const alive = useRef(true);
  const refresh = useCallback(async () => {
    const value = await fetchMaintenance();
    if (alive.current && value !== undefined) setMaintenance(value);
  }, []);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const timer = setInterval(() => void refresh(), MAINTENANCE_POLL_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);
  return { maintenance, refresh };
}

function useGateState(onAppRoute: () => boolean): GateValue {
  const { isLoaded, isSignedIn, sessionId } = useAuth();
  const convexAuth = useConvexAuth();
  const convex = useConvex();
  const signedIn = isLoaded && isSignedIn === true;
  const authenticated = signedIn && convexAuth.isAuthenticated;

  const current = useQuery(api.users.current, authenticated ? {} : "skip");
  const ensureCurrent = useAction(api.users.ensureCurrent);
  const acceptTerms = useMutation(api.users.acceptTerms);
  const setLocale = useMutation(api.users.setLocale);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [recordingTerms, setRecordingTerms] = useState(false);
  const [stalled, setStalled] = useState(false);
  const { maintenance, refresh: recheckMaintenance } = useMaintenance();

  // The Log in / Create account prefill only matters before a session exists.
  useEffect(() => {
    if (signedIn) authDraft.clear();
  }, [signedIn]);

  // users:current, users:ensureCurrent if null, users:current again; once per Clerk session.
  useEffect(() => {
    if (!authenticated || current !== null || !sessionId || lookup?.sessionId === sessionId) return;
    setLookup({ sessionId, status: "running", reason: null });
    (async () => {
      try {
        await ensureCurrent({});
        const again = await convex.query(api.users.current, {});
        setLookup({ sessionId, status: again === null ? "missing" : "found", reason: null });
      } catch (error) {
        setLookup({ sessionId, status: "missing", reason: errorCode(error) });
      }
    })();
  }, [authenticated, current, sessionId, lookup, ensureCurrent, convex]);

  const user = current ?? null;
  const viewer = useMemo(() => (user ? toViewer(user) : null), [user]);
  // Asked for together with users:current, not after it. It is null until the user exists.
  const settings = useUserSettings({ enabled: authenticated });
  const terms = useTermsReference(viewer !== null);

  // A new account records the terms Sign up showed before anything else is decided.
  useEffect(() => {
    if (!viewer || recordingTerms || !signupTerms.isMarked()) return;
    setRecordingTerms(true);
    acceptTerms({})
      .catch(() => {})
      .finally(() => {
        signupTerms.clear();
        setRecordingTerms(false);
      });
  }, [viewer, recordingTerms, acceptTerms]);

  // The app's language, for push text (users:setLocale), once per value.
  useEffect(() => {
    if (!viewer || viewer.is_impersonating) return;
    const language = currentLanguage();
    if (sentLocale.get(viewer.id) === language) return;
    setLocale({ locale: language })
      .then(() => sentLocale.set(viewer.id, language))
      .catch(() => {});
  }, [viewer, setLocale]);

  let gate: Gate;
  if (maintenance) gate = { kind: "maintenance", message: maintenanceText(maintenance, currentLanguage()) };
  else if (!isLoaded) gate = { kind: "loading" };
  else if (!isSignedIn) gate = { kind: "unauthenticated" };
  else if (convexAuth.isLoading) gate = { kind: "loading" };
  else if (!convexAuth.isAuthenticated) gate = { kind: "sessionUnavailable", reason: "not_authenticated" };
  else if (current === undefined) gate = { kind: "loading" };
  else if (viewer === null) {
    gate =
      lookup?.sessionId === sessionId && lookup.status === "missing"
        ? { kind: "sessionUnavailable", reason: lookup.reason }
        : { kind: "loading" };
  } else if (recordingTerms || signupTerms.isMarked() || settings === undefined) gate = { kind: "loading" };
  // An admin acting as someone else passed these gates as themselves, and acceptTerms does
  // nothing while impersonating, so the target's terms and onboarding never block them.
  else if (viewer.is_impersonating) gate = { kind: "app", viewer, settings };
  else {
    const accepted = viewer.terms_accepted_at;
    let termsRequired: boolean | "wait";
    if (!accepted) termsRequired = true;
    else if (terms.status === "ok") termsRequired = needsAcceptance(accepted, terms.reference);
    else if (terms.status === "unreachable") termsRequired = false;
    else termsRequired = needsAcceptance(accepted, FALLBACK_REFERENCE) ? "wait" : false;

    if (termsRequired === "wait") gate = { kind: "loading" };
    else if (termsRequired) gate = { kind: "terms", viewer, isUpdate: accepted !== null };
    else if (!viewer.finished_onboarding) gate = { kind: "onboarding", viewer, settings };
    else gate = { kind: "app", viewer, settings };
  }

  const waiting = gate.kind === "loading";

  // Loads the first screens' lists while the gate waits for the user, once per Clerk session. This
  // effect comes after the queries above, so the user is asked for first and long lists don't delay it.
  const prewarmed = useRef<string | null>(null);
  useEffect(() => {
    if (!waiting || !authenticated || !sessionId || prewarmed.current === sessionId || !onAppRoute()) return;
    prewarmed.current = sessionId;
    prewarmLists(convex);
  }, [waiting, authenticated, sessionId, onAppRoute, convex]);

  // The launch budget includes Clerk loading, before we know whether a session exists.
  const attempt = useAuthAttempt();
  useEffect(() => {
    if (!waiting) {
      setStalled(false);
      return;
    }
    const timer = setTimeout(() => setStalled(true), LOADING_CAP_MS);
    return () => clearTimeout(timer);
  }, [waiting, attempt]);
  if (waiting && stalled) gate = { kind: "sessionUnavailable", reason: "timeout" };

  const retry = useCallback(() => {
    if (!isLoaded) {
      window.location.reload();
      return;
    }
    setStalled(false);
    setLookup(null);
    authRetry.bump();
  }, [isLoaded]);

  // A person who left the screen and comes back has probably fixed the connection; iOS
  // re-runs checkSession on every foreground and token refresh the same way.
  const unavailable = gate.kind === "sessionUnavailable";
  useEffect(() => {
    if (!unavailable) return;
    window.addEventListener("focus", retry);
    window.addEventListener("online", retry);
    return () => {
      window.removeEventListener("focus", retry);
      window.removeEventListener("online", retry);
    };
  }, [unavailable, retry]);

  return { gate, retry, recheckMaintenance };
}

/** `onAppRoute` says whether the address is a signed-in screen's. The gate runs outside the router. */
export function GateProvider({ onAppRoute, children }: { onAppRoute: () => boolean; children: ReactNode }) {
  const value = useGateState(onAppRoute);
  useSessionEndCleanup();
  const viewer = "viewer" in value.gate ? value.gate.viewer : null;
  return (
    <GateContext.Provider value={value}>
      <ViewerContext.Provider value={viewer}>{children}</ViewerContext.Provider>
    </GateContext.Provider>
  );
}
