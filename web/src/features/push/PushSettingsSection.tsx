import { Bell } from "lucide-react";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { ErrorBanner, ListSection, SkeletonRows, Spinner, ToggleRow } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { AutoHeight } from "@/ui/AutoHeight";
import type { usePushSubscription } from "./usePushSubscription";

/** The push switch for this browser, for the Notifications settings screen. `push` is that screen's one `usePushSubscription()`. */
export function PushSettingsSection({ push }: { push: ReturnType<typeof usePushSubscription> }) {
  const viewer = useViewer();
  // The switch acts on this browser, which belongs to the admin, not the impersonated user. The status
  // can turn out unavailable after the section has shown, so it closes rather than vanishing.
  const shown = push.status !== "unavailable" && !viewer.is_impersonating;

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
    <Collapse open={shown}>
      <AutoHeight className="mb-6">
        {push.status === "loading" ? (
          <div className="pt-6"><SkeletonRows variant="value" rows={1} /></div>
        ) : (
          <ListSection header={t("notifications.permission.title")} footer={footer} className="mb-0">
            <ToggleRow
              icon={push.busy ? Spinner : Bell}
              title={t("web.push.thisBrowser")}
              subtitle={subtitle}
              checked={push.status === "on"}
              disabled={push.busy || (push.status !== "on" && push.status !== "off")}
              onCheckedChange={(on) => void (on ? push.enable() : push.disable())}
            />
          </ListSection>
        )}
        <Collapse open={push.failed}>
          <div className="pt-3">
            <ErrorBanner>{t("web.push.failed")}</ErrorBanner>
          </div>
        </Collapse>
      </AutoHeight>
    </Collapse>
  );
}
