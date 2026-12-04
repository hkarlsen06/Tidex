import { isClerkAPIResponseError } from "@clerk/react/errors";
import { isOffline } from "@/data/errors";
import { type MessageKey, t } from "@/i18n";

/** AuthService.message(for:) on iOS: Clerk error code to catalog copy. */
const MESSAGES: Record<string, MessageKey> = {
  form_password_incorrect: "auth.error.invalidLoginCredentials",
  strategy_for_user_invalid: "auth.error.invalidLoginCredentials",
  form_identifier_not_found: "auth.error.userNotFound",
  form_identifier_exists: "auth.error.userAlreadyRegistered",
  external_account_exists: "auth.error.userAlreadyRegistered",
  form_password_length_too_short: "auth.error.passwordMin8",
  form_password_not_strong_enough: "auth.error.passwordMin8",
  form_password_validation_failed: "auth.error.passwordMin8",
  form_password_size_in_bytes_exceeded: "auth.error.passwordMin8",
  form_password_pwned: "auth.error.passwordBreached",
  form_param_format_invalid: "auth.error.invalidEmailFormat",
  form_code_incorrect: "auth.error.invalidCode",
  verification_failed: "auth.error.invalidCode",
  verification_expired: "auth.error.codeExpired",
  too_many_requests: "auth.error.requestRateLimited",
};

/** The first Clerk API error code, or the runtime error code. */
export function clerkCode(error: unknown): string | null {
  if (isClerkAPIResponseError(error)) return error.errors[0]?.code ?? null;
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") return error.code;
  return null;
}

export const isWrongCode = (code: string | null) =>
  code === "form_code_incorrect" || code === "verification_expired" || code === "verification_failed";

export function clerkMessage(error: unknown, fallback: MessageKey = "common.error.generic"): string {
  const code = clerkCode(error);
  const known = code && MESSAGES[code];
  if (known) return t(known);
  return t(isOffline(error) ? "data.export.error.network" : fallback);
}

/**
 * Offline, Clerk drops the failed request and answers with no error and no change, so each auth
 * action checks first and shows the copy iOS shows for an offline auth call. True when it did.
 */
export function stopIfOffline(show: (message: string) => void): boolean {
  if (navigator.onLine) return false;
  show(t("data.export.error.network"));
  return true;
}

/** AuthIdentityInput.isEmail: trimmed and contains "@" and ".". */
export const looksLikeEmail = (value: string) => {
  const v = value.trim();
  return v.includes("@") && v.includes(".");
};

/** Safari ITP may hand back an absolute URL that must be loaded in full; otherwise the gate routes. */
export const finalizeNavigate = ({ decorateUrl }: { decorateUrl: (url: string) => string }) => {
  const url = decorateUrl("/");
  if (url.startsWith("http")) window.location.href = url;
};
