import { api } from "@convex/_generated/api";
import type { settingsRow } from "@convex/userSettings";
import { useQuery } from "convex/react";
import { useOptionalViewer } from "./viewer";

/** The user_settings row as the backend returns it (profile_picture_url in place of the storage id). */
export type UserSettings = Awaited<ReturnType<typeof settingsRow>> & { profile_picture_url?: string | null };

/**
 * The viewer's settings row, null when they have none yet, undefined while loading.
 */
export function useUserSettings(options: { enabled?: boolean } = {}): UserSettings | null | undefined {
  const viewer = useOptionalViewer();
  const enabled = options.enabled ?? viewer !== null;
  return useQuery(api.userSettings.mine, enabled ? {} : "skip") as UserSettings | null | undefined;
}
