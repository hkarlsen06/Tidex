import { LogOut } from "lucide-react";
import { useState } from "react";
import { useSignOut } from "@/app/session";
import { t } from "@/i18n";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection } from "@/ui/List";

/** ProfileSettingsView.sessionsSection: log out here, or on every device. */
export function SessionsSection() {
  const signOut = useSignOut();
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
    <ListSection header={t("profile.sessions.title")}>
      <ListRow
        icon={LogOut}
        title={signingOut === "here" ? t("userMenu.loggingOut") : t("userMenu.logout")}
        onClick={() => void logOut(false)}
        disabled={signingOut !== null}
      />
      <ListRow
        icon={LogOut}
        title={signingOut === "everywhere" ? t("userMenu.logoutEverywhereLoading") : t("userMenu.logoutEverywhere")}
        onClick={() => void logOut(true)}
        disabled={signingOut !== null}
        destructive
      />
    </ListSection>
  );
}
