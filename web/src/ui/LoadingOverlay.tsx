import { t } from "@/i18n";
import { Spinner } from "./Spinner";

/**
 * iOS `.loading(isLoading)`: a light dim and a spinner card over the whole screen. It blocks
 * taps while a request runs, and the dim stays light so the form behind it stays readable.
 */
export function LoadingOverlay({ loading }: { loading: boolean }) {
  if (!loading) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/25" data-testid="loading-overlay">
      <div className="grid size-28 place-items-center rounded-2xl bg-surface shadow-floating">
        <Spinner className="size-9 text-text-2" label={t("common.loading")} />
      </div>
    </div>
  );
}
