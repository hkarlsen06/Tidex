import { useMemo } from "react";
import { currentLanguage, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { relativeText } from "@/features/home/format";
import { relativeCountdown } from "@/features/home/model";
import { DEFAULT_CURRENCY } from "@/ui/currency";
import { formatMoney } from "@/ui/format";
import { useFriendsBootstrap } from "./data";
import { displayName, firstNameOnly } from "./model";
import { priceShifts } from "./pay";
import {
  addDays,
  clockIn,
  dateIn,
  differs,
  endClock,
  type FriendShift,
  type Interval,
  localToday,
  selectPreview,
  shiftsInRange,
  statusAt,
  viewerZone,
} from "./schedule";

export type CounterpartPreview = {
  friendName: string;
  shift: FriendShift;
  interval: Interval;
  showEarnings: boolean;
  currency: string;
  amount: number | null;
};

/**
 * The friend's current, next or last shift for the chat header (counterpartShiftPreview): only
 * while they share their shifts with the viewer. Earnings come from the shared pay engine.
 */
export function useCounterpartPreview(friendId: string | null | undefined, now: number): CounterpartPreview | null {
  const bootstrap = useFriendsBootstrap();
  const minute = Math.floor(now / 60_000);
  return useMemo(() => {
    if (!bootstrap || !friendId) return null;
    const friend = bootstrap.friends.find((f) => f.id === friendId);
    const payload = bootstrap.previewPayloads.find((p) => p.sharer_id === friendId);
    if (!friend?.sharesWithMe || !payload) return null;
    const today = localToday(minute * 60_000);
    const found = selectPreview(shiftsInRange(payload, addDays(today, -30), addDays(today, 30)), payload.owner_time_zone, minute * 60_000);
    if (!found) return null;
    const priced = payload.show_earnings ? priceShifts(payload, [found.shift], found.shift.shiftDate, found.shift.shiftDate)[0] : found.shift;
    const pay = priced?.pay ?? null;
    const job = payload.jobs.find((j) => j.id === found.shift.jobId);
    return {
      friendName: firstNameOnly(friend) || displayName(friend),
      shift: found.shift,
      interval: found.interval,
      showEarnings: payload.show_earnings,
      currency: job?.currency ?? payload.settings.currency ?? DEFAULT_CURRENCY.value,
      amount: payload.show_earnings && pay ? pay.gross : null,
    };
  }, [bootstrap, friendId, minute]);
}

/** CompactFriendShiftPreviewHeader: date and times on the left, countdown and earnings on the right. */
export function CompactShiftPreview({ preview, now, className }: { preview: CounterpartPreview; now: number; className?: string }) {
  const zone = viewerZone();
  const { interval } = preview;
  const status = statusAt(interval, now);
  const date = new Intl.DateTimeFormat(currentLanguage(), { weekday: "short", day: "numeric", month: "short" }).format(
    new Date(`${dateIn(interval.start, zone)}T12:00:00Z`),
  );
  const range = `${clockIn(interval.start, zone)} – ${endClock(interval, zone)}`;
  const ownerRange = `${clockIn(interval.start, interval.zone)} – ${endClock(interval, interval.zone)}`;
  const statusText = status === "active" ? t("sharing.statusActive") : relativeText(relativeCountdown(now > interval.end ? interval.end : interval.start, now, zone, interval.start));
  return (
    // In dark mode the shadow is lost on the black page, so a hairline marks the edge, as on sheets.
    <span className={cn("flex items-start gap-3 rounded-card bg-surface px-4 py-2 text-start shadow-sm dark:ring-1 dark:ring-separator dark:ring-inset", className)}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-text first-letter:uppercase">{date}</span>
        <span className="tabular block text-footnote text-text-2" dir="ltr">
          {range}
        </span>
        {differs(interval, zone) && (
          <span className="tabular block text-caption text-text-3">{t("sharing.time.friendTimeRange", preview.friendName, ownerRange)}</span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className={cn("text-body font-medium tabular", status === "active" ? "text-success" : "text-text")}>{statusText}</span>
        {preview.showEarnings && preview.amount !== null && (
          <span className="tabular text-footnote text-text-2">{formatMoney(preview.amount, preview.currency)}</span>
        )}
      </span>
    </span>
  );
}
