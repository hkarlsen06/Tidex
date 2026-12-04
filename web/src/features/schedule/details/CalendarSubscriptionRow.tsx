import { api } from "@convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { CalendarClock } from "lucide-react";
import { t } from "@/i18n";
import { confirm, ListRow } from "@/ui";

/**
 * What the "Add to Calendar app" row does (calendarSubscriptionRow), or null when it should not
 * show: only once the subscription is known to be off, since a prompt for a feed that already
 * exists would be wrong while it loads. Continue opens the calendar feed settings, where the
 * setup defaults to shifts and events.
 */
export function useCalendarSubscriptionOffer(): (() => Promise<void>) | null {
  const status = useQuery(api.calendarSubscriptions.get, {});
  const navigate = useNavigate();
  if (status === undefined || status?.is_active === true) return null;
  return async () => {
    const ok = await confirm({
      title: t("calendar.subscription.detail.confirmation.title"),
      message: t("calendar.subscription.detail.confirmation.message"),
      confirmLabel: t("common.continue"),
    });
    if (ok) void navigate({ to: "/settings/calendar-sync" });
  };
}

export function CalendarSubscriptionRow({ offer }: { offer: () => Promise<void> }) {
  return <ListRow icon={CalendarClock} iconClassName="text-text-2" title={t("calendar.subscription.detail.cta")} onClick={() => void offer()} chevron />;
}
