import { useRouterState } from "@tanstack/react-router";
import { CloudAlert, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { retryConnection, useSyncState } from "@/data/connection";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { fade, RISE, spring } from "@/ui/motion";
import { Spinner } from "@/ui/Spinner";
import { useUnsavedNotice } from "./useUnsavedNotice";

/**
 * SyncStatusIndicator for the web: a pill that shows only while something is off or in flight.
 * Convex keeps the queries live and runs the writes, so "Offline" and "Reconnecting" stand in
 * for iOS's offline and failed states, and "Syncing" for pending writes.
 * While a change waits for the connection, a notice in the same place says so instead.
 * Friends screens don't show it, as on iOS. Their headers put the friend's name where it floats.
 */
export function ConnectionPill() {
  const state = useSyncState();
  const onFriends = useRouterState({ select: (s) => /^\/friends(\/|$)/.test(s.location.pathname) });
  const notice = useUnsavedNotice();
  const warning = state === "reconnecting";
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-[calc(var(--banner-h,0px)+0.5rem)] z-40 [view-transition-name:connection] flex justify-center px-4 md:ps-[calc(15rem+1rem)] lg:ps-[calc(16.5rem+1rem)]"
      role="status"
      aria-live="polite"
    >
      {/* It drops in from the top and goes back up, and between states it glides to its new width. */}
      <AnimatePresence>
        {state !== "synced" && !onFriends && !notice && (
          <motion.div
            key="pill"
            layout
            data-testid="sync-pill"
            data-state={state}
            initial={{ opacity: 0, y: -RISE }}
            animate={{ opacity: 1, y: 0, transition: { opacity: fade.in, y: spring.page } }}
            exit={{ opacity: 0, y: -RISE, transition: fade.out }}
            transition={{ layout: spring.size }}
            // Set here, so the corners keep their shape while the width animates.
            style={{ borderRadius: 20 }}
            className={cn(
              "pointer-events-auto flex min-h-9 items-center gap-2 px-3 text-footnote font-medium shadow-floating transition-colors",
              // The tint sits on an opaque surface, or the page scrolling under the pill shows through it.
              warning ? "border border-warning/25 bg-surface bg-linear-to-r from-warning/12 to-warning/12 text-text-2" : "bg-surface text-text-2",
              state === "offline" && "text-text-3",
            )}
          >
            <motion.span key={state} layout="position" className="flex animate-fade-in items-center gap-2">
              {state === "syncing" && <Spinner className="size-4" />}
              {state === "reconnecting" && <CloudAlert className="size-4 shrink-0 text-warning" aria-hidden />}
              {state === "offline" && <WifiOff className="size-4 shrink-0 text-text-3" aria-hidden />}
              <span>{state === "syncing" ? t("sync.syncing") : state === "offline" ? t("sync.offline") : t("web.sync.reconnecting")}</span>
              {state !== "syncing" && (
                <button type="button" onClick={retryConnection} className="press-control -my-1 min-h-11 rounded-md px-1 font-semibold text-link underline-offset-2 hover:underline">
                  {t("common.retry")}
                </button>
              )}
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
