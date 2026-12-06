import { api } from "@convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { TriangleAlert, UserRoundExclamationPoint } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { useViewer } from "@/data/viewer";
import { Spinner } from "@/ui/Spinner";

/** The countdown text of ImpersonationExpirationFormatter: hours and minutes, minutes and seconds, then seconds. */
export function expirationText(remainingMs: number): string {
  if (remainingMs <= 0) return t("impersonation.banner.sessionExpiredState");
  const total = Math.floor(remainingMs / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return t("web.impersonation.expiresInHoursMinutes", hours, minutes);
  if (minutes > 0) return t("impersonation.banner.expiresInMinutesSeconds", minutes, seconds);
  return t("impersonation.banner.expiresInSeconds", seconds);
}

const WARN_UNDER_MS = 5 * 60_000;

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * Tells the admin the app is showing someone else's account, and ends the session.
 * It sits above every screen of the signed-in shell while `users:current` says the viewer is
 * impersonated, and publishes its height as `--banner-h` so the sidebar can start below it.
 */
export function ImpersonationBanner() {
  const viewer = useViewer();
  const impersonating = viewer.is_impersonating;
  const session = useQuery(api.impersonation.active, impersonating ? {} : "skip");
  const stop = useMutation(api.impersonation.stop);
  const navigate = useNavigate();
  const [stopping, setStopping] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const expiresAt = session ? Date.parse(session.expires_at) : null;
  const now = useNow(expiresAt !== null);
  const remaining = expiresAt === null ? null : expiresAt - now;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const publish = () => document.documentElement.style.setProperty("--banner-h", `${element.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--banner-h");
    };
  }, [impersonating]);

  if (!impersonating) return null;

  const onStop = async () => {
    if (!session) return;
    setStopping(true);
    setFailed(false);
    try {
      await stop({ session_id: session.id });
      void navigate({ to: "/", replace: true });
    } catch {
      // The banner stays and the button works again.
      setFailed(true);
    } finally {
      setStopping(false);
    }
  };

  const urgent = remaining !== null && remaining < WARN_UNDER_MS;
  const label = t("impersonation.banner.impersonatingUser", viewer.displayName);
  return (
    <div ref={ref} role="region" aria-label={label} className="sticky top-0 z-50 bg-background">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b-2 border-warning bg-warning/15 px-4 py-2.5 md:px-6">
        <UserRoundExclamationPoint className="size-6 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-subheadline font-semibold text-text" title={label}>
            {label}
          </p>
          {remaining !== null && (
            <p className={urgent ? "flex items-center gap-1 text-caption font-medium text-danger" : "text-caption text-text-2"}>
              {urgent && <TriangleAlert className="size-3.5" aria-hidden />}
              <span className="tabular">{expirationText(remaining)}</span>
            </p>
          )}
          {failed && (
            <p role="alert" className="text-caption text-danger">
              {t("web.impersonation.stopFailed")}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onStop}
          disabled={stopping || !session}
          aria-label={t("common.accessibility.stopImpersonating")}
          className="relative inline-flex min-h-11 min-w-20 items-center justify-center rounded-sm bg-danger px-4 text-subheadline font-semibold text-on-danger disabled:opacity-60"
        >
          <span className={stopping ? "invisible" : undefined}>{t("common.stop")}</span>
          {stopping && <Spinner className="absolute" />}
        </button>
      </div>
    </div>
  );
}
