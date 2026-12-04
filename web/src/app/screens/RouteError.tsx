import type { ErrorComponentProps } from "@tanstack/react-router";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { errorCode, errorMessage } from "@/data/errors";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";

/**
 * A screen whose data failed to load. `payroll_update_required` means the server has pay
 * rules this bundle doesn't know, so the only fix is loading the new bundle.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const outdated = errorCode(error) === "payroll_update_required";
  return (
    <div role="alert" className="grid min-h-[60dvh] place-items-center px-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        {outdated ? (
          <RefreshCw className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
        ) : (
          <TriangleAlert className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
        )}
        <h1 className="text-title3 font-semibold text-text">{outdated ? t("web.update.title") : errorMessage(error)}</h1>
        {outdated && <p className="mt-2 text-body text-text-2">{t("web.update.message")}</p>}
        <div className="mt-8 w-full">
          <Button block onClick={() => (outdated ? window.location.reload() : reset())}>
            {outdated ? t("web.update.reload") : t("common.retry")}
          </Button>
        </div>
      </div>
    </div>
  );
}
