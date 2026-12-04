import { Link } from "@tanstack/react-router";
import {
  Banknote,
  Bell,
  CalendarClock,
  CalendarPlus,
  FileText,
  LogOut,
  type LucideIcon,
  MessageSquare,
  Palette,
  Repeat,
  ShieldCheck,
  Sparkles,
  UserLock,
} from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { useSignOut } from "@/app/session";
import { useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { Avatar } from "@/ui/Avatar";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection } from "@/ui/List";
import { Page } from "@/ui/Page";
import { PageHeader } from "@/ui/PageHeader";
import { ConnectAIPromoCard } from "./ConnectAIPromoCard";
import { useAiListings } from "./useAiListings";

/** SettingsView.settingsList: the profile card, then the sections in iOS order. */
export function SettingsRoot() {
  const viewer = useViewer();
  const settings = useUserSettings();
  const listings = useAiListings();
  const signOut = useSignOut();
  const [signingOut, setSigningOut] = useState<"here" | "everywhere" | null>(null);
  // The Admin row hides while impersonating, because the viewer is then the target user.
  const showAdmin = viewer.role === "admin" && !viewer.is_impersonating;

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

  const row = (to: React.ComponentProps<typeof ListRow>["to"], icon: LucideIcon, title: string) => (
    <ListRow to={to} icon={icon} title={title} />
  );

  return (
    <Page width="content">
      <PageHeader title={t("settings.title")} />

      <Link
        to="/settings/profile"
        aria-label={`${t("profile.title")}: ${viewer.displayName}`}
        className="mb-6 flex items-center gap-4 rounded-lg bg-surface px-4 py-3 transition-colors hover:bg-surface-2/60"
      >
        <Avatar src={settings?.profile_picture_url ?? viewer.avatar_url} name={viewer.displayName} size={64} decorative />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 block text-title2 font-bold text-text">{viewer.displayName}</span>
          {viewer.email && <span className="block truncate text-footnote text-text-2">{viewer.email}</span>}
        </span>
      </Link>

      <ConnectAIPromoCard listings={listings} />

      <ListSection header={t("settings.menu.account.label")}>
        {row("/settings/security", UserLock, t("settings.menu.security.label"))}
      </ListSection>

      <ListSection header={t("settings.group.preferences")}>
        {row("/settings/notifications", Bell, t("settings.menu.notifications.label"))}
        {row("/settings/appearance", Palette, t("settings.menu.appearance.label"))}
      </ListSection>

      <ListSection header={t("settings.group.work")}>
        {row("/settings/jobs", Banknote, t("settings.menu.pay.label"))}
        {row("/settings/recurring", Repeat, t("settings.menu.recurringShifts.label"))}
        {row("/settings/calendar-sync", CalendarClock, t("calendar.subscription.title"))}
        {row("/settings/calendar-import", CalendarPlus, t("calendarImport.title"))}
      </ListSection>

      <ListSection header={t("settings.group.supportData")}>
        {row("/settings/ai", Sparkles, t("settings.connectAI.label"))}
        {row("/settings/feedback", MessageSquare, t("settings.menu.feedback.label"))}
        {row("/settings/data", FileText, t("settings.menu.data.label"))}
      </ListSection>

      {showAdmin && (
        <ListSection header={t("settings.group.admin")}>
          {row("/settings/admin", ShieldCheck, t("settings.menu.admin.label"))}
        </ListSection>
      )}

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
    </Page>
  );
}
