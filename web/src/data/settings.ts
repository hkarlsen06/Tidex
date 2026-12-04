import { api } from "@convex/_generated/api";
import type { settingsRow } from "@convex/userSettings";
import { useQuery } from "convex/react";
import { useOptionalViewer } from "./viewer";

/** The user_settings row as the backend returns it (profile_picture_url in place of the storage id). */
export type UserSettings = Awaited<ReturnType<typeof settingsRow>> & { profile_picture_url?: string | null };

/**
 * The viewer's settings row, null when they have none yet, undefined while loading.
 * Reads through sync:pull until the backend has a dedicated settings query.
 */
export function useUserSettings(options: { enabled?: boolean } = {}): UserSettings | null | undefined {
  const viewer = useOptionalViewer();
  const enabled = options.enabled ?? viewer !== null;
  const page = useQuery(api.sync.pull, enabled ? { table: "user_settings", after: 0, limit: 1 } : "skip");
  if (page === undefined) return undefined;
  return (page.rows[0] as UserSettings | undefined) ?? null;
}
