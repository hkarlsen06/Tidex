import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useCallback, useRef } from "react";
import { useNotificationPreferences } from "@/data/reads";
import { errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { DEFAULT_REMINDERS } from "./reminders";

export type Prefs = { reminders: boolean; minutes: number[]; shared: boolean };

/**
 * The viewer's notification preferences, with the iOS defaults before a first write, and `save`.
 * Like iOS, every write sends all three fields, and writes run one at a time.
 */
export function useReminderPrefs() {
  const viewer = useViewer();
  const row = useNotificationPreferences();
  const upsert = useMutation(api.notificationPreferences.upsert);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef<Prefs | null>(null);
  const inFlight = useRef(0);

  const prefs: Prefs | undefined =
    row === undefined
      ? undefined
      : {
          reminders: row?.shift_reminders_enabled ?? true,
          minutes: [...(row?.shift_reminder_minutes_array ?? DEFAULT_REMINDERS)].sort((a, b) => b - a),
          shared: row?.shared_shifts_enabled ?? true,
        };
  // Between writes, the server's row is the base, so a change from the iPhone is not overwritten.
  if (inFlight.current === 0 && prefs) latest.current = prefs;

  /** Resolves to an error message, or null when saved. */
  const save = useCallback(
    (changes: Partial<Prefs>): Promise<string | null> => {
      inFlight.current += 1;
      const run = async () => {
        const base = latest.current;
        if (!base) return errorMessage(null);
        const next = { ...base, ...changes };
        try {
          await upsert({
            expected_user_id: viewer.id,
            shift_reminders_enabled: next.reminders,
            shift_reminder_minutes_array: next.minutes,
            shared_shifts_enabled: next.shared,
          });
          latest.current = next;
          return null;
        } catch (error) {
          return errorMessage(error);
        } finally {
          inFlight.current -= 1;
        }
      };
      const result = chain.current.then(run, run);
      chain.current = result;
      return result;
    },
    [upsert, viewer.id],
  );

  return { prefs, save };
}
