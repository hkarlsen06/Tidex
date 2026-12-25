import { Clock, Plus } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { t } from "@/i18n";
import { PushSettingsSection } from "@/features/push/PushSettingsSection";
import { usePushSubscription } from "@/features/push/usePushSubscription";
import { ListRow, ListSection, ToggleRow } from "@/ui/List";
import { SkeletonRows } from "@/ui/Skeleton";
import { useRowMotion } from "@/ui/rowMotion";
import { reminderLabel } from "./reminderFormat";
import { ReminderSheet } from "./ReminderSheet";
import { MAX_REMINDERS, withReminder, withoutReminder } from "./reminders";
import { SettingsError, SettingsPage } from "./SettingsPage";
import { useReminderPrefs } from "./useReminderPrefs";

type Picker = { editing: number | null; fromEmptyToggle: boolean };

/**
 * NotificationSettingsView: shift reminders (up to four, longest first) and shared-shift
 * alerts, behind the browser's push switch. Smart notifications are scheduled on the phone
 * and have no control here.
 */
export function NotificationsScreen() {
  const { prefs, save } = useReminderPrefs();
  const push = usePushSubscription();
  // The server sends shared-shift pushes to every device by the shared-shift switch, so a browser that
  // blocks notifications leaves the preferences editable. An iPhone keeps its own preferences once it
  // has them (NotificationPreferencesRepository.saveFromServer) and sends them all back on its next
  // edit there (SyncCoordinator+NotificationPreferences). Reminders here go to every browser with push on.
  const [picker, setPicker] = useState<Picker | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rowMotion = useRowMotion();

  const persist = async (changes: Parameters<typeof save>[0]) => {
    setError(null);
    const failure = await save(changes);
    if (failure) setError(failure);
  };

  const minutes = prefs?.minutes ?? [];
  const remindersOn = (prefs?.reminders ?? false) && minutes.length > 0;

  const toggleReminders = (on: boolean) => {
    // Turning reminders on with nothing to remind about asks for a time first.
    if (on && minutes.length === 0) return setPicker({ editing: null, fromEmptyToggle: true });
    void persist({ reminders: on });
  };

  const savePicked = (picked: number) => {
    const current = picker!;
    setPicker(null);
    const replacing = current.editing ?? undefined;
    const next = withReminder(minutes, picked, replacing);
    if (next.length === minutes.length && next.every((m, i) => m === minutes[i])) return;
    // An earlier save may still be on its way, so the list is built from what it leaves behind.
    void persist((saved) => ({ minutes: withReminder(saved.minutes, picked, replacing), reminders: true }));
  };

  const cancelPicker = () => {
    if (picker?.fromEmptyToggle && minutes.length === 0 && prefs?.reminders) void persist({ reminders: false });
    setPicker(null);
  };

  const deletePicked = () => {
    const current = picker!;
    setPicker(null);
    const { editing } = current;
    if (editing === null) return;
    void persist((saved) => {
      const next = withoutReminder(saved.minutes, editing);
      return { minutes: next, reminders: next.length > 0 };
    });
  };

  return (
    <SettingsPage title={t("notifications.title")}>
      <SettingsError error={error} onDismiss={() => setError(null)} />

      <PushSettingsSection push={push} />

      {!prefs ? (
        <SkeletonRows variant="value" />
      ) : (
        <>
          <ListSection footer={t("notifications.reminders.description")}>
            <ToggleRow
              title={t("notifications.reminders.sectionTitle")}
              checked={remindersOn}
              onCheckedChange={toggleReminders}
            />
            <AnimatePresence initial={false}>
              {remindersOn &&
                minutes.map((m) => (
                  <motion.div key={m} {...rowMotion}>
                    <ListRow icon={Clock} title={<span className="tabular-nums">{reminderLabel(m)}</span>} chevron onClick={() => setPicker({ editing: m, fromEmptyToggle: false })} />
                  </motion.div>
                ))}
              {remindersOn && minutes.length < MAX_REMINDERS && (
                <motion.div key="add" {...rowMotion}>
                  <ListRow icon={Plus} title={t("notifications.reminders.addTime")} onClick={() => setPicker({ editing: null, fromEmptyToggle: false })} />
                </motion.div>
              )}
            </AnimatePresence>
          </ListSection>

          <ListSection footer={t("notifications.shared.description")}>
            <ToggleRow
              title={t("notifications.shared.sectionTitle")}
              checked={prefs.shared}
              onCheckedChange={(shared) => void persist({ shared })}
            />
          </ListSection>
        </>
      )}

      <ReminderSheet
        open={picker !== null}
        editing={picker?.editing ?? null}
        onSave={savePicked}
        onDelete={deletePicked}
        onCancel={cancelPicker}
      />
    </SettingsPage>
  );
}
