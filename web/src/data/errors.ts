import { ConvexError } from "convex/values";
import { type MessageKey, t } from "@/i18n";

/** The `code` of a ConvexError thrown by the backend, or null for anything else. */
export function errorCode(error: unknown): string | null {
  if (error instanceof ConvexError) {
    const data = error.data as unknown;
    if (typeof data === "string") return data;
    if (data && typeof data === "object" && typeof (data as { code?: unknown }).code === "string") {
      return (data as { code: string }).code;
    }
  }
  return null;
}

const SERVER_CODES: Record<string, MessageKey> = {
  not_authorized: "common.error.notAuthenticated",
  wrong_user: "common.error.notAuthenticated",
  conflict: "common.error.conflict",
  default_job_exists: "common.error.conflict",
  already_exists: "calendar.subscription.error.already_active",
  username_taken: "profile.errors.usernameTaken",
  username_blocked: "profile.errors.nameSafetyFilter",
  username_invalid: "profile.errors.usernameInvalid",
  occurrence_gone: "web.shifts.occurrenceGone",
};

/** No connection, or a fetch that failed before reaching the server. */
export const isOffline = (error: unknown) =>
  !navigator.onLine || (error instanceof TypeError && /fetch|network/i.test(error.message));

/**
 * Copy for a failed call, like UserFacingError on iOS. Server text never reaches the
 * screen (some of it is Norwegian only); unknown codes get `fallback`.
 */
export function errorMessage(error: unknown, fallback: MessageKey = "common.error.generic"): string {
  const code = errorCode(error);
  if (code !== null) return t(SERVER_CODES[code] ?? "common.error.generic");
  return t(isOffline(error) ? "data.export.error.network" : fallback);
}
