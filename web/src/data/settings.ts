import { api } from "@convex/_generated/api";
import type { settingsRow } from "@convex/userSettings";
import type { FunctionArgs } from "convex/server";
import { useMutation, useQuery } from "convex/react";
import { useMemo } from "react";
import { errorCode, errorMessage } from "./errors";
import { useOptionalViewer, useViewer } from "./viewer";
import { enqueue } from "./writes";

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

export type SettingsChanges = FunctionArgs<typeof api.userSettings.update>["set"];
export type SettingsClear = NonNullable<FunctionArgs<typeof api.userSettings.update>["clear"]>[number];
export type SettingsWriteResult =
  | { status: "ok"; row: UserSettings }
  | { status: "conflict"; row: UserSettings | null }
  | { status: "error"; code: string | null; message: string };

// What a new iOS install writes (SyncCoordinator+UserSettings insertUserSettings).
const NEW_SETTINGS = {
  theme: "system",
  calendar_content_color_style: "workplace",
  show_dashboard_clock_buttons: true,
  default_startup_tab: "home",
  monthly_goals_by_month: {},
} as const;

/**
 * Writes the viewer's user_settings row. `update` creates the row first when there is
 * none (with the iOS defaults), queues behind earlier settings writes, and retries a
 * conflict once on the server's revision, like `useWrites`.
 */
export function useSettingsWrites() {
  const viewer = useViewer();
  const settings = useUserSettings();
  const insert = useMutation(api.userSettings.insert);
  const updateMutation = useMutation(api.userSettings.update);

  return useMemo(() => {
    let revision = settings?.revision as number | undefined;
    const run = async (call: () => Promise<unknown>): Promise<SettingsWriteResult & { existed?: boolean }> => {
      try {
        const result = (await call()) as { status: string; row: UserSettings | null };
        if (result.row) revision = result.row.revision as number;
        if (result.status === "exists") return { status: "ok", row: result.row!, existed: true };
        return result as SettingsWriteResult;
      } catch (error) {
        return { status: "error", code: errorCode(error), message: errorMessage(error) };
      }
    };
    const update = (set: SettingsChanges, clear?: SettingsClear[]): Promise<SettingsWriteResult> =>
      enqueue("user_settings", async () => {
        if (revision === undefined) {
          const created = await run(() =>
            insert({ row: { ...NEW_SETTINGS, ...set } as never, expected_user_id: viewer.id }),
          );
          // A new row already holds `set`; one that existed still needs the update below.
          if (created.status !== "ok" || (!created.existed && !clear?.length)) return created;
        }
        const attempt = (expected: number) =>
          run(() =>
            updateMutation({
              expected_revision: expected,
              expected_user_id: viewer.id,
              set,
              ...(clear?.length ? { clear } : {}),
            }),
          );
        const first = await attempt(revision!);
        if (first.status !== "conflict" || first.row === null) return first;
        return await attempt(first.row.revision as number);
      });
    return { update };
  }, [viewer.id, settings?.revision, insert, updateMutation]);
}
