import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { t } from "@/i18n";
import { Logo } from "@/ui/Logo";
import { fade } from "@/ui/motion";
import { Spinner } from "@/ui/Spinner";

// How many Splash screens are on the page. Several places render one while something resolves, often
// one right after another, so one SplashHost draws them all and only goes away when the last does.
let requests = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const change = (by: number) => {
  requests += by;
  for (const listener of listeners) listener();
};

/** A wait shorter than this shows the logo alone, so a quick load never flashes a spinner. */
const SPINNER_AFTER_MS = 400;

/** LoadingView: logo and spinner while Clerk and the Tidex user resolve. It holds the screen's place while SplashHost draws it. */
export function Splash() {
  useLayoutEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
  return <div className="min-h-dvh" />;
}

/**
 * Draws the Splash over the page, mounted once at the root. The splash fades out over the screen
 * that replaces it, so the hand-off from loading to the app is a crossfade rather than a cut, and
 * the spinner only shows once a wait is long enough to need it.
 */
export function SplashHost() {
  const showing = useSyncExternalStore(subscribe, () => requests > 0, () => false);
  // The spinner mounts only once the wait is long. A delayed fade-in on it would still be pending,
  // and be cut off, whenever a quick load ends the splash first.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!showing) return;
    const timer = window.setTimeout(() => setSlow(true), SPINNER_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [showing]);
  return (
    <AnimatePresence>
      {showing && (
        <motion.div
          key="splash"
          className="fixed inset-0 z-50 grid place-items-center bg-background"
          role="status"
          aria-label={t("common.loading")}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: fade.in }}
          exit={{ opacity: 0, pointerEvents: "none", transition: fade.out }}
        >
          <div className="flex flex-col items-center gap-6">
            <Logo size={72} />
            {/* Its place is kept, so the logo doesn't move when it arrives. */}
            <span className="flex size-5">
              {slow && (
                <span className="flex animate-fade-in">
                  <Spinner className="text-text-3" />
                </span>
              )}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
