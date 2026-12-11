import { monthGridDays } from "@/features/shifts/dates";
import { WEEKDAY_KEYS } from "@/features/shifts/MultiDateCalendar";
import { MAX_TIME_CHIPS } from "@/features/shifts/timeInput";
import { t } from "@/i18n";
import { Skeleton } from "@/ui";
import { MODE_GRID } from "./modes";

/**
 * Single mode's outline while Add loads: the totals, the month's grid, a row of usual times and the
 * two time fields, where the form will put them. Most people have usual times, so the row is there.
 */
export function AddSkeleton({ year, month }: { year: number; month: number }) {
  return (
    <div role="status" aria-label={t("common.loading")} className={`${MODE_GRID} gap-y-4`}>
      <div aria-hidden>
        <div className="flex min-h-9 items-center px-1 pb-2">
          <Skeleton className="h-5 w-28" />
        </div>
        <div className="mb-1 grid grid-cols-7 gap-1 text-center text-caption font-semibold text-text-3">
          {WEEKDAY_KEYS.map((key) => (
            <span key={key}>{t(key)}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {monthGridDays(year, month).map(({ date, inMonth }) => (
            <span key={date} className={inMonth ? "min-h-14 rounded-md bg-surface" : "min-h-14"} />
          ))}
        </div>
      </div>
      <div aria-hidden className="flex flex-col gap-2 self-start lg:pt-9">
        <div className="flex gap-2 overflow-hidden pb-1 sm:flex-wrap">
          {Array.from({ length: MAX_TIME_CHIPS }, (_, i) => (
            <span key={i} className="h-11 w-[6.25rem] shrink-0 rounded-sm bg-surface-2" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <span className="h-[3.75rem] rounded-lg bg-surface-2" />
          <span className="h-[3.75rem] rounded-lg bg-surface-2" />
        </div>
      </div>
    </div>
  );
}
