import { useMemo } from "react";
import { useNow } from "@/features/home/data";
import { relativeText } from "@/features/home/format";
import { relativeCountdown } from "@/features/home/model";
import { clockIn } from "@/features/friends/schedule";
import { formatDate } from "@/features/shifts/dates";
import type { PricedShift } from "@/features/shifts/pricing";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { dayBar, endClock, endsNextDay, nextOf, statusAt, timedShifts, viewerZone } from "./nextShift";

const HOURS = ["00", "06", "12", "18", "24"];

function DayTrack({ from, to, now, active }: { from: number; to: number; now: number | null; active: boolean }) {
  return (
    <div aria-hidden dir="ltr" className="flex flex-col gap-1.5 pt-0.5">
      <div className="relative h-1.5 rounded-full bg-text-3/20">
        <div
          className={cn("absolute inset-y-0 min-w-1.5 rounded-full", active ? "bg-success" : "bg-brand")}
          style={{ insetInlineStart: `${from * 100}%`, width: `${Math.max(to - from, 0) * 100}%` }}
        />
        {now !== null && (
          <div className="absolute top-1/2 h-4 w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface" style={{ left: `${now * 100}%` }}>
            <div className="absolute inset-y-0.5 start-0.5 w-[3px] rounded-full bg-text" />
          </div>
        )}
      </div>
      <div className="flex justify-between text-[10px] font-medium tabular-nums text-text-3">
        {HOURS.map((hour) => (
          <span key={hour}>{hour}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * The shift in progress, or else the next one, under the calendar (NextShiftDayCard and
 * ShiftDayCard): its status, date and times, and the shift on a 24-hour bar.
 */
export function NextShiftCard({ shifts, onOpen }: { shifts: readonly PricedShift[]; onOpen: (shift: PricedShift) => void }) {
  const now = useNow(1000);
  const timed = useMemo(() => timedShifts(shifts), [shifts]);
  const next = nextOf(timed, now);
  if (!next) return null;
  const { interval, shift } = next;
  const zone = viewerZone();
  const active = statusAt(interval, now) === "active";
  const status = active ? t("sharing.statusActive") : relativeText(relativeCountdown(now > interval.end ? interval.end : interval.start, now, zone, interval.start));
  const start = clockIn(interval.start, zone);
  const end = endClock(interval, zone);
  const date = formatDate(shift.shift.shift_date, { weekday: "long", day: "numeric", month: "short" });
  const bar = dayBar(interval, now, zone);
  return (
    <button
      type="button"
      data-testid="next-shift-card"
      onClick={() => onOpen(shift)}
      aria-label={`${status}, ${date}, ${t("calendar.accessibility.timeRange", start, end)}`}
      className="mt-4 flex w-full flex-col gap-3 rounded-card bg-surface p-4 text-start focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {/* The times hold their place while the countdown ticks, and the labels take what is left. */}
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          {active ? (
            <span className="flex w-fit items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-caption font-semibold text-success tabular-nums">
              <span className="size-1.5 rounded-full bg-success" aria-hidden />
              {status}
            </span>
          ) : (
            <span className="text-headline font-semibold text-text tabular-nums">{status}</span>
          )}
          <span className="truncate text-footnote font-medium text-text-2">{date}</span>
        </span>
        <span dir="ltr" className="shrink-0 text-title2 font-bold tabular-nums whitespace-nowrap text-text">
          {start}–{end}
          {endsNextDay(interval, zone) && <sup className="ms-0.5 text-caption2">+1</sup>}
        </span>
      </span>
      <DayTrack {...bar} active={active} />
    </button>
  );
}

/** The countdown under the next upcoming shift's row in the list (NextShiftCountdownText). */
export function NextShiftCountdown({ shift }: { shift: PricedShift }) {
  const now = useNow(1000);
  const timed = useMemo(() => timedShifts([shift])[0], [shift]);
  if (!timed) return <p className="pt-1 pb-2 text-center text-caption text-text-3">---</p>;
  const { interval } = timed;
  const text =
    statusAt(interval, now) === "active"
      ? t("common.inProgress")
      : relativeText(relativeCountdown(now > interval.end ? interval.end : interval.start, now, viewerZone(), interval.start));
  return (
    <p className="pt-1 pb-2 text-center text-caption text-text-3" data-testid="next-shift-countdown">
      {text}
    </p>
  );
}
