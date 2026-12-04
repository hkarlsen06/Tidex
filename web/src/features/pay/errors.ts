import { type MessageKey, t } from "@/i18n";

// The pay screens' copy for server codes, from JobsRepositoryError and the pay view model's
// messages on iOS. Anything else falls back to the caller's iOS fallback key.
const PAY_CODES: Record<string, MessageKey> = {
  wage_snapshot_exists: "settings.pay.error.dateConflict",
  default_job_exists: "common.error.conflict",
  currency_immutable: "settings.pay.error.tariffCurrencyLocked",
  job_has_active_dependents: "settings.pay.error.cannotDeleteWorkplaceWithHistory.message",
  job_not_available: "settings.pay.error.jobNotFound",
  not_found: "settings.pay.error.jobNotFound",
  not_archived: "settings.pay.error.archiveBeforeDeleting",
  history_changed: "settings.pay.error.deletionChanged",
  wrong_user: "common.error.notAuthenticated",
  not_authorized: "common.error.notAuthenticated",
  conflict: "common.error.conflict",
  payroll_update_required: "common.error.unexpectedResponse",
};

/** Copy for a failed pay write: `{ code }` from `useWrites`, or a thrown ConvexError's code. */
export function payErrorMessage(code: string | null | undefined, fallback: MessageKey = "settings.pay.error.saveFailed"): string {
  if (code == null && typeof navigator !== "undefined" && !navigator.onLine) return t("data.export.error.network");
  return t((code != null && PAY_CODES[code]) || fallback);
}
