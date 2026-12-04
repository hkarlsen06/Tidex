import { Calendar, ChartColumn, House, type LucideIcon, Users } from "lucide-react";
import type { MessageKey } from "@/i18n";
import type { UserSettings } from "@/data/settings";

export type TabId = "home" | "shifts" | "stats" | "sharing" | "profile";

/** MainTabView's tabs. Profile is drawn with the user's avatar and first name. */
export const TABS: readonly { id: TabId; to: "/" | "/schedule" | "/stats" | "/friends" | "/settings"; label: MessageKey; icon?: LucideIcon }[] = [
  { id: "home", to: "/", label: "tabs.home", icon: House },
  { id: "shifts", to: "/schedule", label: "tabs.shifts", icon: Calendar },
  { id: "stats", to: "/stats", label: "tabs.stats", icon: ChartColumn },
  { id: "sharing", to: "/friends", label: "tabs.sharing", icon: Users },
  { id: "profile", to: "/settings", label: "tabs.profile" },
];

// iOS dropped the Add tab, and a stored "add" opens Home there too (MainTabView.startupTab).
const STARTUP_PATHS: Record<UserSettings["default_startup_tab"], string> = {
  home: "/",
  shifts: "/schedule",
  add: "/",
  stats: "/stats",
  sharing: "/friends",
};

/** Where the app opens: user_settings.default_startup_tab, Home when unknown. */
export const startupPath = (settings: UserSettings | null | undefined) =>
  STARTUP_PATHS[settings?.default_startup_tab ?? "home"] ?? "/";
