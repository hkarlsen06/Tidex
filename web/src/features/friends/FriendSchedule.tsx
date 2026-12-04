import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { CalendarMinus, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { currentLanguage, t } from "@/i18n";
import { useUserSettings } from "@/data/settings";
import { PAYROLL_REVISION } from "@/data/writes";
import { cn } from "@/ui/cn";
import { DEFAULT_CURRENCY } from "@/ui/currency";
import { formatAmount, formatEmptyMoney, formatMoney } from "@/ui/format";
import { JobBadge } from "@/ui/JobColor";
import { Money } from "@/ui/Money";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { Spinner } from "@/ui/Spinner";
import { firstNameOnly, type Friend } from "./model";
import { priceShifts } from "./pay";
import {
  addDays,
  BOUNDARY_DAYS,
  byDateStartId,
  type FriendShift,
  isoWeek,
  type MonthPayload,
  monthsBetween,
  shiftsInRange,
  timeControl,
  viewerDated,
  viewerZone,
  visibleRange,
} from "./schedule";

type YearMonth = { year: number; month: number };

const DISPLAY_KEY = "sharedScheduleTimeDisplay";
type TimeDisplay = "viewer" | "schedule";
const displayListeners = new Set<() => void>();

/** "Your time" or the friend's, one choice for every friend (SharedScheduleTimeDisplay). */
function useTimeDisplay(): [TimeDisplay, (value: TimeDisplay) => void] {
  const value = useSyncExternalStore(
    (l) => (displayListeners.add(l), () => displayListeners.delete(l)),
    () => {
      try {
        return localStorage.getItem(DISPLAY_KEY) === "schedule" ? "schedule" : "viewer";
      } catch {
        return "viewer";
      }
    },
  );
  const set = (next: TimeDisplay) => {
    try {
      localStorage.setItem(DISPLAY_KEY, next);
    } catch {}
    displayListeners.forEach((l) => l());
  };
  return [value, set];
}

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The month a friend's schedule opens on (FriendInitialMonthResolver). */
export function initialMonth(previewDate: string | null, latestShiftDate: string | null, hasRecurring: boolean): YearMonth {
  const date = previewDate ?? (!hasRecurring ? latestShiftDate : null) ?? todayLocal();
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

const shiftMonth = ({ year, month }: YearMonth, by: number): YearMonth => {
  const index = year * 12 + month - 1 + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

/** sharedMonth for every month the widened grid touches: one to three live queries. */
function useMonthPayloads(ownerId: string, ym: YearMonth) {
  const grid = visibleRange(ym.year, ym.month);
  const months = monthsBetween(addDays(grid.start, -BOUNDARY_DAYS), addDays(grid.end, BOUNDARY_DAYS));
  const slot = (i: number) =>
    months[i] ? { owner_id: ownerId, year: months[i][0], month: months[i][1], payroll_revision: PAYROLL_REVISION } : ("skip" as const);
  const results = [useQuery(api.sharing.sharedMonth, slot(0)), useQuery(api.sharing.sharedMonth, slot(1)), useQuery(api.sharing.sharedMonth, slot(2))];
  const current = results[months.findIndex(([y, m]) => y === ym.year && m === ym.month)];
  const loaded = results.slice(0, months.length);
  return { grid, current, loading: loaded.some((r) => r === undefined), payloads: loaded.filter((r): r is MonthPayload => !!r) };
}

/** A friend's shared month as a list of ISO weeks (SharedShiftsListView in list mode). */
export function FriendSchedule({ friend, start }: { friend: Friend; start: YearMonth }) {
  const [ym, setYm] = useState(start);
  const [display, setDisplay] = useTimeDisplay();
  const settings = useUserSettings();
  const { grid, current, loading, payloads } = useMonthPayloads(friend.id, ym);
  const zone = viewerZone();
  const now = Date.now();

  const all = useMemo(() => {
    const byId = new Map<string, FriendShift>();
    const from = addDays(grid.start, -BOUNDARY_DAYS);
    const to = addDays(grid.end, BOUNDARY_DAYS);
    for (const payload of payloads) {
      for (const shift of priceShifts(payload, shiftsInRange(payload, from, to), from, to)) byId.set(shift.id, shift);
    }
    return [...byId.values()].sort(byDateStartId);
  }, [payloads, grid.start, grid.end]);

  const ownerZone = current?.owner_time_zone ?? null;
  const control = current ? timeControl(all, ownerZone, zone, now) : "none";
  const shown =
    control === "choice" && display === "viewer"
      ? viewerDated(all, ownerZone, zone, grid.start, grid.end)
      : all.filter((s) => s.shiftDate >= grid.start && s.shiftDate <= grid.end);
  const showEarnings = current?.show_earnings ?? friend.sharesWithMe?.showEarningsToMe ?? false;
  const jobs = new Map((current?.jobs ?? []).filter((j) => !j.deleted_at).map((j) => [j.id, j]));
  const currency = current?.settings.currency ?? settings?.currency ?? DEFAULT_CURRENCY.value;
  const monthLabel = new Intl.DateTimeFormat(currentLanguage(), { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(ym.year, ym.month - 1, 1));

  const weeks = useMemo(() => {
    const groups = new Map<string, { week: number; shifts: FriendShift[] }>();
    for (const shift of shown) {
      const { year, week } = isoWeek(shift.shiftDate);
      const key = `${year}-W${String(week).padStart(2, "0")}`;
      if (!groups.has(key)) groups.set(key, { week, shifts: [] });
      groups.get(key)!.shifts.push(shift);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, g]) => ({ key, ...g }));
  }, [shown]);

  let body;
  if (current === null) {
    body = <p className="py-10 text-center text-subheadline text-text-2">{t("sharing.error.noShareAccess")}</p>;
  } else if (loading && all.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 py-12 text-subheadline text-text-2">
        <Spinner className="size-6" />
        {t("sharing.loadingShifts")}
      </div>
    );
  } else if (shown.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 py-12 text-center">
        <CalendarMinus className="size-12 text-text-3" strokeWidth={1.5} aria-hidden />
        <p className="text-body font-medium text-text">{t("shifts.empty.noShiftsThisMonth")}</p>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-5">
        {control !== "none" && <TimeControlView control={control} display={display} onDisplay={setDisplay} friend={friend} />}
        {weeks.map(({ key, week, shifts }) => {
          const total = shifts.reduce((sum, s) => sum + (s.pay ? (s.pay.taxEnabled ? s.pay.net : s.pay.gross) : 0), 0);
          const priced = shifts.some((s) => s.pay);
          // Hidden earnings keep the placeholder; shared ones show once the pay engine priced them.
          const totalText = !showEarnings ? formatEmptyMoney(currency) : priced ? formatMoney(total, currency) : "";
          return (
            <section key={key} aria-label={totalText ? t("shifts.accessibility.weekTotal", `${t("shifts.weekLabel")} ${week}`, totalText) : `${t("shifts.weekLabel")} ${week}`}>
              <h3 className="mb-2 flex items-baseline justify-between px-1">
                <span className="text-footnote text-text-2">
                  {t("shifts.weekLabel")} <span className="font-semibold text-text">{week}</span>
                </span>
                {!showEarnings ? (
                  <span className="tabular text-footnote font-semibold text-text-3">{totalText}</span>
                ) : priced ? (
                  <Money amount={total} currency={currency} className="text-footnote font-semibold text-text" />
                ) : null}
              </h3>
              <ul className="flex flex-col gap-2">
                {shifts.map((shift) => (
                  <ShiftRow
                    key={shift.id}
                    shift={shift}
                    showEarnings={showEarnings}
                    currency={(shift.jobId && jobs.get(shift.jobId)?.currency) || currency}
                    job={jobs.size > 1 && shift.jobId ? (jobs.get(shift.jobId) ?? null) : null}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <section aria-labelledby="friend-schedule-title" className="mt-2">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="friend-schedule-title" className="text-title3 font-semibold text-text first-letter:uppercase">
          {monthLabel}
        </h2>
        <div className="flex items-center">
          <button type="button" className="grid size-11 place-items-center rounded-full text-link hover:bg-surface-2" aria-label={t("common.previousMonth")} onClick={() => setYm((v) => shiftMonth(v, -1))}>
            <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
          </button>
          <button type="button" className="grid size-11 place-items-center rounded-full text-link hover:bg-surface-2" aria-label={t("common.nextMonth")} onClick={() => setYm((v) => shiftMonth(v, 1))}>
            <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
          </button>
        </div>
      </div>
      {body}
    </section>
  );
}

function TimeControlView({
  control,
  display,
  onDisplay,
  friend,
}: {
  control: "choice" | "unknownZone";
  display: TimeDisplay;
  onDisplay: (value: TimeDisplay) => void;
  friend: Friend;
}) {
  if (control === "unknownZone") return <p className="text-center text-caption text-text-2">{t("sharing.time.unknown")}</p>;
  const name = firstNameOnly(friend).trim();
  return (
    <SegmentedControl
      aria-label={t("sharing.time.yourTime")}
      value={display}
      onValueChange={onDisplay}
      options={[
        { value: "viewer", label: t("sharing.time.yourTime") },
        { value: "schedule", label: name ? t("sharing.time.friendTime", name) : t("sharing.time.theirTime") },
      ]}
    />
  );
}

function ShiftRow({
  shift,
  showEarnings,
  currency,
  job,
}: {
  shift: FriendShift;
  showEarnings: boolean;
  currency: string;
  job: { name: string; color?: string | null } | null;
}) {
  const language = currentLanguage();
  const date = new Date(`${shift.shiftDate}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(date);
  const dayMonth = new Intl.DateTimeFormat(language, { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
  const today = shift.shiftDate === todayLocal();
  const amount = shift.pay ? (shift.pay.taxEnabled ? shift.pay.net : shift.pay.gross) : null;
  return (
    <li className={cn("flex items-start gap-3 rounded-card bg-surface px-4 py-3", today && "ring-2 ring-brand")}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 text-body font-semibold text-text">
          <span className="first-letter:uppercase">{weekday}</span>
          <span className="font-normal text-text-3">·</span>
          <span className="font-normal text-text-3">{dayMonth}</span>
          {today && <span className="rounded-full bg-brand px-2 py-0.5 text-caption2 font-semibold text-on-brand">{t("common.today")}</span>}
        </p>
        <p className="tabular mt-1 flex items-center gap-1.5 text-subheadline text-text-2">
          <Clock className="size-4" aria-hidden />
          {`${shift.startTime}–${shift.endTime}`}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {!showEarnings ? (
          <span className="tabular text-title3 font-semibold text-text-3">{formatEmptyMoney(currency)}</span>
        ) : amount !== null ? (
          <Money amount={amount} currency={currency} className="text-title3 font-semibold text-text" />
        ) : null}
        {job?.name ? (
          <JobBadge color={job.color} className="max-w-24 truncate text-caption">
            {job.name}
          </JobBadge>
        ) : showEarnings && shift.pay?.taxEnabled && shift.pay.tax > 0 ? (
          <span className="tabular text-footnote text-text-3">
            {formatAmount(shift.pay.gross)} − {formatAmount(shift.pay.tax)}
          </span>
        ) : null}
      </div>
    </li>
  );
}
