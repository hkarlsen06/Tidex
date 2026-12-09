import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { CalendarDays, CalendarMinus, ChevronLeft, ChevronRight, Clock, List } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { BottomDock } from "@/app/BottomDock";
import { MonthPager } from "@/features/month/MonthPager";
import { createMonthStore, useSharedMonth } from "@/features/month/store";
import { CELL_MODE_KEY, CELL_MODES, type CellMode, useStoredChoice, VIEW_MODE_KEY, VIEW_MODES, type ViewMode } from "@/features/schedule/prefs";
import { ViewModeToggle } from "@/features/schedule/ViewModeToggle";
import { currentLanguage, t, tx } from "@/i18n";
import { useUserSettings } from "@/data/settings";
import { PAYROLL_REVISION } from "@/data/writes";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { DEFAULT_CURRENCY } from "@/ui/currency";
import { formatAmount, formatEmptyMoney, formatMoney } from "@/ui/format";
import { JobBadge } from "@/ui/JobColor";
import { Money } from "@/ui/Money";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";
import { useIsWide } from "@/ui/useMediaQuery";
import { formatLongDate } from "@/features/shifts/dates";
import { formatTimeRange } from "@/features/shifts/format";
import { earningsOf } from "./calendar";
import { FriendCalendar, MoneySum } from "./FriendCalendar";
import { FriendShiftSheet, type TimeDisplay } from "./FriendShiftSheet";
import { avatarUrl, displayName, firstNameOnly, type Friend } from "./model";
import { priceFriendShifts } from "./pay";
import {
  addDays,
  BOUNDARY_DAYS,
  byDateStartId,
  type FriendShift,
  isoWeek,
  localToday,
  type MonthPayload,
  monthsBetween,
  timeControl,
  viewerDated,
  viewerZone,
  visibleRange,
} from "./schedule";

type YearMonth = { year: number; month: number };

const HIGHLIGHT_MS = 3000;

const DISPLAY_KEY = "sharedScheduleTimeDisplay";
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

/** The month a friend's schedule opens on (FriendInitialMonthResolver). */
export function initialMonth(previewDate: string | null, latestShiftDate: string | null, hasRecurring: boolean): YearMonth {
  const date = previewDate ?? (!hasRecurring ? latestShiftDate : null) ?? localToday();
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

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

/**
 * A friend's shared month as a calendar or a list of ISO weeks (SharedShiftsListView). On a phone the
 * month and view controls float over the tab bar, as on iOS, with "Show my shifts" above them.
 */
export function FriendSchedule({ friend, start, highlight }: { friend: Friend; start: YearMonth; highlight?: readonly string[] }) {
  const [store] = useState(() => createMonthStore(start));
  const ym = useSharedMonth(store);
  const docked = !useIsWide();
  const [lit, setLit] = useState<ReadonlySet<string>>(() => new Set(highlight));
  const [display, setDisplay] = useTimeDisplay();
  const [viewMode, setViewMode] = useStoredChoice<ViewMode>(VIEW_MODE_KEY, VIEW_MODES, "calendar");
  const [cellMode, setCellMode] = useStoredChoice<CellMode>(CELL_MODE_KEY, CELL_MODES, "hours");
  const [superimposing, setSuperimposing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [day, setDay] = useState<readonly FriendShift[] | null>(null);
  const settings = useUserSettings();
  const { grid, current, loading, payloads } = useMonthPayloads(friend.id, ym);
  // The dates a shared_shift push named stay lit for a moment once their shifts are shown, as
  // FriendsView waits for loadShiftsForSelectedSharer before scheduleHighlightAutoClear.
  useEffect(() => {
    if (lit.size === 0 || loading) return;
    const timer = window.setTimeout(() => setLit(new Set()), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [lit, loading]);
  const zone = viewerZone();
  const now = Date.now();
  const calendar = viewMode === "calendar";

  const all = useMemo(() => {
    const from = addDays(grid.start, -BOUNDARY_DAYS);
    const to = addDays(grid.end, BOUNDARY_DAYS);
    return priceFriendShifts(payloads, from, to).sort(byDateStartId);
  }, [payloads, grid.start, grid.end]);

  const ownerZone = current?.owner_time_zone ?? null;
  const control = current ? timeControl(all, ownerZone, zone, now) : "none";
  // Laying the friend's shifts over your own needs one clock, so the calendar uses yours.
  const effectiveDisplay: TimeDisplay = superimposing && calendar ? "viewer" : display;
  const shown =
    control === "choice" && effectiveDisplay === "viewer"
      ? viewerDated(all, ownerZone, zone, grid.start, grid.end)
      : all.filter((s) => s.shiftDate >= grid.start && s.shiftDate <= grid.end);
  const showEarnings = current?.show_earnings ?? friend.sharesWithMe?.showEarningsToMe ?? false;
  const jobs = new Map((current?.jobs ?? []).filter((j) => !j.deleted_at).map((j) => [j.id, j]));
  const currency = current?.settings.currency ?? settings?.currency ?? DEFAULT_CURRENCY.value;
  const currencyOf = (shift: FriendShift) => (shift.jobId && jobs.get(shift.jobId)?.currency) || currency;
  const jobOf = (shift: FriendShift) => (jobs.size > 1 && shift.jobId ? (jobs.get(shift.jobId) ?? null) : null);
  const monthLabel = new Intl.DateTimeFormat(currentLanguage(), { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(ym.year, ym.month - 1, 1));
  const name = firstNameOnly(friend).trim();
  const timeNode = control !== "none" ? <TimeControlView control={control} display={display} onDisplay={setDisplay} friend={friend} /> : null;
  // The details sheet takes the shift as the friend recorded it, and shows the other clock beside it.
  const opened = openId ? (all.find((s) => s.id === openId) ?? shown.find((s) => s.id === openId) ?? null) : null;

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
  } else if (calendar) {
    body = (
      <FriendCalendar
        key={`${ym.year}-${ym.month}`}
        year={ym.year}
        month={ym.month}
        shown={shown}
        recorded={all}
        friendName={name}
        showEarnings={showEarnings}
        currencyOf={currencyOf}
        jobNameOf={(shift) => jobOf(shift)?.name ?? null}
        cellMode={cellMode}
        onCellMode={setCellMode}
        superimposing={superimposing}
        canMarkOverlap={control === "none" || (control === "choice" && effectiveDisplay === "viewer")}
        timeControl={timeNode}
        onOpenDay={(shifts) => (shifts.length > 1 ? setDay(shifts) : setOpenId(shifts[0]!.id))}
        highlighted={lit}
      />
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
        {timeNode}
        {weeks.map(({ key, week, shifts }) => {
          const totals = earningsOf(shifts, currencyOf).map((e) => ({ currency: e.currency, amount: e.net }));
          // Hidden earnings keep the placeholder; shared ones show once the pay engine priced them.
          const totalText = !showEarnings ? formatEmptyMoney(currency) : totals.map((a) => formatMoney(a.amount, a.currency)).join(" + ");
          return (
            <section key={key} aria-label={totalText ? t("shifts.accessibility.weekTotal", `${t("shifts.weekLabel")} ${week}`, totalText) : `${t("shifts.weekLabel")} ${week}`}>
              <h3 className="mb-2 flex items-baseline justify-between px-1">
                <span className="text-footnote text-text-2">
                  {t("shifts.weekLabel")} <span className="font-semibold text-text">{week}</span>
                </span>
                {!showEarnings ? (
                  <span className="tabular text-footnote font-semibold text-text-3">{totalText}</span>
                ) : totals.length > 0 ? (
                  <MoneySum amounts={totals} className="text-footnote font-semibold text-text" />
                ) : null}
              </h3>
              <ul className="flex flex-col gap-2">
                {shifts.map((shift) => (
                  <ShiftRow key={shift.id} shift={shift} showEarnings={showEarnings} currency={currencyOf(shift)} job={jobOf(shift)} lit={lit.has(shift.shiftDate)} onOpen={() => setOpenId(shift.id)} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  const arrow = "grid size-11 place-items-center rounded-full text-link hover:bg-surface-2";
  const toggleView = () => setViewMode(calendar ? "list" : "calendar");
  // Its own glass at the trailing edge, as Add sits over the month on the add screen.
  const superimposeToggle = calendar && current && (
    <button
      type="button"
      aria-pressed={superimposing}
      onClick={() => setSuperimposing((on) => !on)}
      data-testid="superimpose-toggle"
      className={cn("glass-floating flex h-[50px] items-center self-end rounded-full px-4 text-subheadline font-medium", superimposing ? "text-link" : "text-text")}
    >
      <span>{tx(superimposing ? "sharing.superimpose.hideMyShifts" : "sharing.superimpose.showMyShifts")}</span>
    </button>
  );
  return (
    <section aria-labelledby="friend-schedule-title" className="mt-2">
      <div className={cn("flex items-center justify-between gap-2", !docked && "mb-4")}>
        <h2 id="friend-schedule-title" className={cn("text-title3 font-semibold text-text first-letter:uppercase", docked && "sr-only")}>
          {monthLabel}
        </h2>
        {!docked && (
          <div className="flex items-center">
            <Button variant="icon" aria-label={calendar ? t("shifts.viewMode.showList") : t("shifts.viewMode.showCalendar")} onClick={toggleView}>
              {calendar ? <List className="size-6" aria-hidden /> : <CalendarDays className="size-6" aria-hidden />}
            </Button>
            <button type="button" className={arrow} aria-label={t("common.previousMonth")} onClick={() => store.goToPrevious()}>
              <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
            </button>
            <button type="button" className={arrow} aria-label={t("common.nextMonth")} onClick={() => store.goToNext()}>
              <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
            </button>
          </div>
        )}
      </div>
      {body}
      {docked ? (
        <>
          <div className="pb-dock" aria-hidden />
          <BottomDock>
            {superimposeToggle}
            <div className="flex items-center gap-2">
              <ViewModeToggle view={viewMode} hasConflict={false} disabled={false} onToggle={toggleView} />
              <MonthPager store={store} className="min-w-0 flex-1" />
            </div>
          </BottomDock>
        </>
      ) : (
        superimposeToggle && <div className="mt-4 flex justify-end">{superimposeToggle}</div>
      )}
      <FriendDaySheet
        shifts={day}
        onOpenChange={(open) => !open && setDay(null)}
        showEarnings={showEarnings}
        currencyOf={currencyOf}
        jobOf={jobOf}
        onOpenShift={(shift) => (setDay(null), setOpenId(shift.id))}
      />
      <FriendShiftSheet
        shift={opened}
        open={opened !== null}
        onOpenChange={(open) => !open && setOpenId(null)}
        ownerZone={ownerZone}
        display={effectiveDisplay}
        friendName={name}
        showEarnings={showEarnings}
        currency={opened ? currencyOf(opened) : currency}
        job={opened ? jobOf(opened) : null}
        owner={{ id: friend.id, displayName: displayName(friend), avatarUrl: avatarUrl(friend) }}
      />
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

/** A friend's day with more than one shift, as rows that open each one (SharedDayShiftsSheet). */
function FriendDaySheet({
  shifts,
  onOpenChange,
  showEarnings,
  currencyOf,
  jobOf,
  onOpenShift,
}: {
  shifts: readonly FriendShift[] | null;
  onOpenChange: (open: boolean) => void;
  showEarnings: boolean;
  currencyOf: (shift: FriendShift) => string;
  jobOf: (shift: FriendShift) => { name: string; color?: string | null } | null;
  onOpenShift: (shift: FriendShift) => void;
}) {
  // Keeps the last day on screen while the sheet animates closed.
  const [shown, setShown] = useState(shifts);
  if (shifts && shifts !== shown) setShown(shifts);
  const rows = useMemo(() => [...(shown ?? [])].sort(byDateStartId), [shown]);
  return (
    <Sheet open={shifts !== null} onOpenChange={onOpenChange} title={rows[0] ? formatLongDate(rows[0].shiftDate) : ""}>
      <ul className="flex flex-col gap-2 pt-2" data-testid="friend-day-sheet">
        {rows.map((shift) => (
          <ShiftRow key={shift.id} shift={shift} showEarnings={showEarnings} currency={currencyOf(shift)} job={jobOf(shift)} onOpen={() => onOpenShift(shift)} />
        ))}
      </ul>
    </Sheet>
  );
}

/** One shared shift: day, time range and, when the owner shares earnings, the pay (SharedShiftRow). */
export function ShiftRow({
  shift,
  showEarnings,
  currency,
  job,
  lit,
  onOpen,
}: {
  shift: FriendShift;
  showEarnings: boolean;
  currency: string;
  job: { name: string; color?: string | null } | null;
  /** A push named this day, so the row pulses for a moment. */
  lit?: boolean;
  /** Without it the row is plain content, as in a chat snapshot card. */
  onOpen?: () => void;
}) {
  const language = currentLanguage();
  const date = new Date(`${shift.shiftDate}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(date);
  const dayMonth = new Intl.DateTimeFormat(language, { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
  const today = shift.shiftDate === localToday();
  const amount = shift.pay ? (shift.pay.taxEnabled ? shift.pay.net : shift.pay.gross) : null;
  return (
    <li>
      <Row
        onOpen={onOpen}
        className={cn("flex min-h-11 w-full items-start gap-3 rounded-card bg-surface px-4 py-3 text-start", onOpen && "hover:bg-surface-2", (today || lit) && "ring-2 ring-brand", lit && "motion-safe:animate-pulse")}
      >
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-1.5 text-body font-semibold text-text">
            <span className="first-letter:uppercase">{weekday}</span>
            <span className="font-normal text-text-3">·</span>
            <span className="font-normal text-text-3">{dayMonth}</span>
            {today && <span className="rounded-full bg-brand px-2 py-0.5 text-caption2 font-semibold text-on-brand">{t("common.today")}</span>}
          </p>
          <p className="tabular mt-1 flex items-center gap-1.5 text-subheadline text-text-2">
            <Clock className="size-4" aria-hidden />
            {formatTimeRange(shift.startTime, shift.endTime)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {!showEarnings ? (
            <span className="tabular text-title3 font-semibold text-text-3">{formatEmptyMoney(currency)}</span>
          ) : amount !== null ? (
            <Money amount={amount} currency={currency} className="text-title3 font-semibold text-text" />
          ) : null}
          {job?.name ? (
            <JobBadge color={job.color} className="max-w-32 truncate text-caption">
              {job.name}
            </JobBadge>
          ) : showEarnings && shift.pay?.taxEnabled && shift.pay.tax > 0 ? (
            <span className="tabular text-footnote text-text-3">
              {formatAmount(shift.pay.gross)} − {formatAmount(shift.pay.tax)}
            </span>
          ) : null}
        </div>
      </Row>
    </li>
  );
}

/** A button when the row opens something, plain content otherwise. */
function Row({ onOpen, className, children }: { onOpen?: () => void; className: string; children: ReactNode }) {
  if (!onOpen) return <div className={className}>{children}</div>;
  return (
    <button type="button" onClick={onOpen} className={className}>
      {children}
    </button>
  );
}
