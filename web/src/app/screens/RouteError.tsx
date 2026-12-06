import type { ErrorComponentProps } from "@tanstack/react-router";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { errorCode, errorMessage } from "@/data/errors";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";

/**
 * A screen whose data failed to load. `payroll_update_required` means the server has pay
 * rules this bundle doesn't know, so the only fix is loading the new bundle.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const outdated = errorCode(error) === "payroll_update_required";
  return (
    <div role="alert" className="grid min-h-[60dvh] place-items-center">
      <EmptyState
        icon={outdated ? RefreshCw : TriangleAlert}
        heading="h1"
        title={outdated ? t("web.update.title") : errorMessage(error)}
        message={outdated ? t("web.update.message") : undefined}
        action={<Button onClick={() => (outdated ? window.location.reload() : reset())}>{outdated ? t("web.update.reload") : t("common.retry")}</Button>}
      />
    </div>
  );
}
