import { Bell } from "lucide-react";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { ErrorBanner, ListSection, ToggleRow } from "@/ui";
import type { usePushSubscription } from "./usePushSubscription";

/** The push switch for this browser, for the Notifications settings screen. `push` is that screen's one `usePushSubscription()`. */
export function PushSettingsSection({ push }: { push: ReturnType<typeof usePushSubscription> }) {
  const viewer = useViewer();
  // The switch acts on this browser, which belongs to the admin, not the impersonated user.
  if (push.status === "unavailable" || viewer.is_impersonating) return null;

  const subtitle =
    push.status === "unsupported"
      ? t("web.push.unsupported")
      : push.status === "install"
        ? t("web.push.installHint")
        : push.status === "denied"
          ? t("notifications.permission.denied")
          : undefined;
  const footer = push.status === "denied" ? t("web.push.blockedHint") : push.status === "on" || push.status === "off" ? t("web.push.footer") : undefined;

  return (
    <>
      <ListSection header={t("notifications.permission.title")} footer={footer}>
        <ToggleRow
          icon={Bell}
          title={t("web.push.thisBrowser")}
          subtitle={subtitle}
          checked={push.status === "on"}
          disabled={push.busy || (push.status !== "on" && push.status !== "off")}
          onCheckedChange={(on) => void (on ? push.enable() : push.disable())}
        />
      </ListSection>
      {push.failed && <ErrorBanner className="-mt-3 mb-6">{t("web.push.failed")}</ErrorBanner>}
    </>
  );
}
