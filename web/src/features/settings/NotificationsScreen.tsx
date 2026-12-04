import { Clock, Plus } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { ErrorBanner } from "@/ui/Banner";
import { PushSettingsSection } from "@/features/push/PushSettingsSection";
import { usePushSubscription } from "@/features/push/usePushSubscription";
import { ListRow, ListSection, ToggleRow } from "@/ui/List";
import { reminderLabel } from "./reminderFormat";
import { ReminderSheet } from "./ReminderSheet";
import { MAX_REMINDERS, withReminder, withoutReminder } from "./reminders";
import { SettingsPage } from "./SettingsPage";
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
    const next = withReminder(minutes, picked, current.editing ?? undefined);
    if (next.length === minutes.length && next.every((m, i) => m === minutes[i])) return;
    void persist({ minutes: next, reminders: true });
  };

  const cancelPicker = () => {
    if (picker?.fromEmptyToggle && minutes.length === 0 && prefs?.reminders) void persist({ reminders: false });
    setPicker(null);
  };

  const deletePicked = () => {
    const current = picker!;
    setPicker(null);
    if (current.editing === null) return;
    const next = withoutReminder(minutes, current.editing);
    void persist({ minutes: next, reminders: next.length > 0 });
  };

  return (
    <SettingsPage title={t("notifications.title")}>
      {error && (
        <ErrorBanner onDismiss={() => setError(null)} className="mb-4">
          {error}
        </ErrorBanner>
      )}

      <PushSettingsSection push={push} />

      <ListSection header={t("notifications.reminders.sectionTitle")} footer={t("notifications.reminders.description")}>
        <ToggleRow
          title={t("notifications.reminders.sectionTitle")}
          checked={remindersOn}
          disabled={!prefs}
          onCheckedChange={toggleReminders}
        />
        {remindersOn &&
          minutes.map((m) => (
            <ListRow key={m} icon={Clock} title={reminderLabel(m)} chevron onClick={() => setPicker({ editing: m, fromEmptyToggle: false })} />
          ))}
        {remindersOn && minutes.length < MAX_REMINDERS && (
          <ListRow icon={Plus} title={t("notifications.reminders.addTime")} onClick={() => setPicker({ editing: null, fromEmptyToggle: false })} />
        )}
      </ListSection>

      <ListSection header={t("notifications.shared.sectionTitle")} footer={t("notifications.shared.description")}>
        <ToggleRow
          title={t("notifications.shared.sectionTitle")}
          checked={prefs?.shared ?? false}
          disabled={!prefs}
          onCheckedChange={(shared) => void persist({ shared })}
        />
      </ListSection>

      <p className="px-4 text-footnote text-text-3">{t("web.settings.notifications.accountNote")}</p>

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
