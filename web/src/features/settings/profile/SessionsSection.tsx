import { LogOut } from "lucide-react";
import { useState } from "react";
import { useSignOut } from "@/app/session";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection } from "@/ui/List";
import { Spinner } from "@/ui/Spinner";

/** The row's icon while it signs out, as iOS swaps the icon for a ProgressView. */
const SigningOut = ({ className }: { className?: string }) => <Spinner className={className} />;

/** ProfileSettingsView.sessionsSection: log out here, or on every device. */
export function SessionsSection() {
  const signOut = useSignOut();
  // While an admin acts as someone else, the sessions "everywhere" would end are the admin's own.
  const acting = useViewer().is_impersonating;
  const [signingOut, setSigningOut] = useState<"here" | "everywhere" | null>(null);

  const logOut = async (everywhere: boolean) => {
    if (everywhere) {
      const ok = await confirm({
        title: t("userMenu.logoutEverywhereConfirmTitle"),
        message: t("userMenu.logoutEverywhereConfirmDescription"),
        confirmLabel: t("userMenu.logoutEverywhereConfirmAction"),
        cancelLabel: t("userMenu.logoutEverywhereConfirmCancel"),
        destructive: true,
      });
      if (!ok) return;
    }
    setSigningOut(everywhere ? "everywhere" : "here");
    try {
      await signOut({ everywhere });
    } catch {
      setSigningOut(null);
    }
  };

  return (
    <ListSection header={t("profile.sessions.title")} footer={acting ? t("web.settings.impersonating") : undefined}>
      <ListRow
        icon={signingOut === "here" ? SigningOut : LogOut}
        title={signingOut === "here" ? t("userMenu.loggingOut") : t("userMenu.logout")}
        onClick={() => void logOut(false)}
        disabled={signingOut !== null}
      />
      <ListRow
        icon={signingOut === "everywhere" ? SigningOut : LogOut}
        title={signingOut === "everywhere" ? t("userMenu.logoutEverywhereLoading") : t("userMenu.logoutEverywhere")}
        onClick={() => void logOut(true)}
        disabled={signingOut !== null || acting}
        destructive
      />
    </ListSection>
  );
}
