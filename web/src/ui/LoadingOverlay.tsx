import { AnimatePresence, motion } from "motion/react";
import { t } from "@/i18n";
import { fade } from "./motion";
import { Spinner } from "./Spinner";

/** A request that ends sooner than this never shows the overlay, though it still blocks taps from the start. */
const SHOW_AFTER_S = 0.15;

/**
 * iOS `.loading(isLoading)`: a light dim and a spinner card over the whole screen. It blocks
 * taps while a request runs, and the dim stays light so the form behind it stays readable.
 */
export function LoadingOverlay({ loading }: { loading: boolean }) {
  return (
    <AnimatePresence>
      {loading && (
        <motion.div
          key="loading"
          className="fixed inset-0 z-50 grid place-items-center bg-black/25"
          data-testid="loading-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { ...fade.in, delay: SHOW_AFTER_S } }}
          // Taps go through as soon as the request is done, while the dim fades.
          exit={{ opacity: 0, pointerEvents: "none", transition: fade.out }}
        >
          <div className="glass-floating grid size-28 place-items-center rounded-2xl">
            <Spinner className="size-9 text-text-2" label={t("common.loading")} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
