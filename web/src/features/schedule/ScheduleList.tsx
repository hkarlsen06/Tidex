import { AnimatePresence, motion } from "motion/react";
import { ArrowRightLeft, CalendarClock, CalendarPlus, Copy, History, Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import type { EventRow as EventData } from "@/data/reads";
import { canMove } from "./interaction";
import { currentLocale, t } from "@/i18n";
import { formatDate } from "@/features/shifts/dates";
import { MonthSlide } from "@/features/shifts/MonthSlide";
import type { PricedShift } from "@/features/shifts/pricing";
import { Button, cn, EmptyState, formatMoney } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import type { ListItem, WeekGroup } from "./model";
import { NextShiftCountdown } from "./NextShiftCard";
import { EventRow, ShiftRow } from "./rows";
import { type ScheduleData, shiftFlags } from "./useScheduleData";
import { scrollBehavior } from "@/ui/scrollBehavior";

export type RowActions = {
  onOpenShift: (shift: PricedShift) => void;
  onEditShift: (shift: PricedShift) => void;
  onCopy: (shift: PricedShift) => void;
  onMove: (shift: PricedShift) => void;
  onDeleteShift: (shift: PricedShift) => void;
  onOpenEvent: (event: EventData) => void;
  onEditEvent: (event: EventData) => void;
  onDeleteEvent: (event: EventData) => void;
  onAddOn: (date: string) => void;
};

const iconButton =
  "press-control pointer-events-auto grid size-10 place-items-center rounded-full text-text-2 hover:bg-text/8 hover:text-text focus-visible:-outline-offset-2";

type Entry = { label: string; icon: ReactNode; run: () => void; destructive?: boolean };

/**
 * The row's actions as buttons while a mouse hovers the row or the keyboard is in it. Touch screens
 * reach them through the details sheet, as there is no menu on the row on iOS either. They fade in
 * over the card's end, on the card's own colour, so nothing in the row moves aside for them.
 */
function RowHoverActions({ entries, name }: { entries: Entry[]; name: string }) {
  return (
    <div
      className={cn(
        "pointer-events-none invisible absolute inset-y-0 end-0 hidden items-center gap-0.5 rounded-e-[calc(var(--radius-card)-2px)] bg-(--row-bg) ps-8 pe-1 opacity-0",
        "transition-[opacity,visibility,background-color] duration-150 ease-in",
        "[mask-image:linear-gradient(to_left,black_calc(100%-2rem),transparent)] rtl:[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]",
        "@md:flex @md:group-hover:visible @md:group-hover:opacity-100 @md:group-hover:duration-200 @md:group-hover:ease-out",
        "@md:group-has-[:focus-visible]:visible @md:group-has-[:focus-visible]:opacity-100 @md:focus-within:visible @md:focus-within:opacity-100",
      )}
      data-testid="row-actions"
    >
      {entries.map((entry) => (
        <button key={entry.label} type="button" className={cn(iconButton, entry.destructive && "hover:text-danger")} aria-label={`${entry.label}: ${name}`} title={entry.label} onClick={entry.run}>
          {entry.icon}
        </button>
      ))}
    </div>
  );
}

const icon = "size-4";

function shiftEntries(shift: PricedShift, actions: RowActions): Entry[] {
  return [
    { label: t("shifts.editButton"), icon: <Pencil className={icon} aria-hidden />, run: () => actions.onEditShift(shift) },
    { label: t("common.copy"), icon: <Copy className={icon} aria-hidden />, run: () => actions.onCopy(shift) },
    ...(canMove(shift) ? [{ label: t("shifts.move"), icon: <ArrowRightLeft className={icon} aria-hidden />, run: () => actions.onMove(shift) }] : []),
    { label: t("shifts.actions.delete"), icon: <Trash2 className={icon} aria-hidden />, run: () => actions.onDeleteShift(shift), destructive: true },
  ];
}

function eventEntries(event: EventData, actions: RowActions): Entry[] {
  return [
    { label: t("shifts.editButton"), icon: <Pencil className={icon} aria-hidden />, run: () => actions.onEditEvent(event) },
    { label: t("shifts.actions.delete"), icon: <Trash2 className={icon} aria-hidden />, run: () => actions.onDeleteEvent(event), destructive: true },
  ];
}

function WeekHeader({ group, fallbackCurrency }: { group: WeekGroup; fallbackCurrency: string }) {
  const label = `${t("shifts.weekLabel")} ${group.weekNumber}`;
  const total = (group.total.length > 0 ? group.total : [{ amount: 0, currency: fallbackCurrency }]).map((g) => formatMoney(g.amount, g.currency)).join(" + ");
  return (
    <h3 className="tabular-nums flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 label-inset-card pt-4 pb-1 text-subheadline font-semibold" aria-label={t("shifts.accessibility.weekTotal", label, total)}>
      <span><span className="font-medium text-text-2">{t("shifts.weekLabel")}</span> <span className="text-text">{group.weekNumber}</span></span>
      <span className="ms-auto text-end text-text" data-testid="week-total">{total}</span>
    </h3>
  );
}

function TodayPlaceholder({ date, onAdd }: { date: string; onAdd: () => void }) {
  return (
    <button
      type="button"
      data-today
      onClick={onAdd}
      aria-label={`${formatDate(date, { weekday: "long", day: "numeric", month: "long" })}, ${t("common.today")}. ${t("shifts.accessibility.addShiftTodayHint")}`}
      className="pressable flex min-h-[4.25rem] w-full items-center justify-between gap-3 rounded-card border-2 border-brand bg-surface px-4 py-2.5 text-start hover:bg-[color-mix(in_srgb,var(--color-surface-2)_60%,var(--color-surface))] focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="text-body font-medium text-text-3">{formatDate(date, { weekday: "short" })} · {formatDate(date, { day: "numeric", month: "short" })}</span>
      <span className="inline-flex min-w-0 items-center gap-1 text-end text-subheadline font-semibold wrap-anywhere text-link">
        <Plus className="size-4 shrink-0" aria-hidden />
        {t("shifts.empty.addShift")}
      </span>
    </button>
  );
}

function Row({ item, data, actions, nextShiftId }: { item: ListItem; data: ScheduleData; actions: RowActions; nextShiftId: string | null }) {
  if (item.kind === "today") return <TodayPlaceholder date={item.date} onAdd={() => actions.onAddOn(item.date)} />;
  if (item.kind === "event") {
    const name = item.event.note;
    return (
      <EventRow event={item.event} date={item.date} today={item.date === data.clock.today} onOpen={() => actions.onOpenEvent(item.event)} actions={<RowHoverActions name={name} entries={eventEntries(item.event, actions)} />} />
    );
  }
  const name = formatDate(item.shift.shift.shift_date, { weekday: "long", day: "numeric", month: "long" });
  return (
    <>
      <ShiftRow shift={item.shift} flags={shiftFlags(data, item.shift)} onOpen={() => actions.onOpenShift(item.shift)} actions={<RowHoverActions name={name} entries={shiftEntries(item.shift, actions)} />} />
      <Collapse open={item.shift.shift.id === nextShiftId}>
        <NextShiftCountdown shift={item.shift} />
      </Collapse>
    </>
  );
}

/** A past or future month with no shifts (monthEmptyState): the copy and icon follow which side of today it is. */
function EmptyMonth({ monthName, future, onAdd }: { monthName: string; future: boolean; onAdd: () => void }) {
  return (
    <EmptyState
      icon={future ? CalendarClock : History}
      title={future ? t("shifts.empty.noShiftsInMonth", monthName) : t("shifts.empty.noShifts")}
      message={future ? t("shifts.empty.planAhead") : t("shifts.empty.noPastRecords", monthName.toLocaleLowerCase(currentLocale()))}
      action={<Button onClick={onAdd}><Plus className="size-5" aria-hidden />{t("shifts.empty.addShift")}</Button>}
    />
  );
}

/**
 * The month as ISO-week groups, or the empty state when it has none. On arrival the list
 * scrolls to its first conflict, else to today (scrollToTodayItem).
 */
export function ScheduleList({
  groups,
  data,
  actions,
  emptyMonthName,
  isCurrentMonth,
  isFutureMonth,
  nextShiftId,
  monthKey,
  jobFilter = null,
  onAdd,
  highlighted,
  highlightedShiftIds,
}: {
  groups: WeekGroup[];
  data: ScheduleData;
  actions: RowActions;
  emptyMonthName: string;
  isCurrentMonth: boolean;
  isFutureMonth: boolean;
  /** The shift whose row carries the countdown. */
  nextShiftId: string | null;
  /** The displayed month as year * 12 + month. A change restarts the arrival scroll. */
  monthKey: number;
  /** The job the list is filtered to. A change fades the list in anew. */
  jobFilter?: string | null;
  onAdd: () => void;
  /** Dates whose shifts pulse for a few seconds, as the calendar does. */
  highlighted?: ReadonlySet<string>;
  /** When not empty, only these shifts pulse on those dates. */
  highlightedShiftIds?: ReadonlySet<string>;
}) {
  const hasRows = groups.some((group) => group.items.some((item) => item.kind !== "today"));
  const empty = !hasRows && (!data.hasAnyShift || !isCurrentMonth);
  const list = useRef<HTMLDivElement>(null);
  // A row or a week that comes or goes while the list is on screen opens or closes its place. Rows
  // that arrive with a new month or filter don't, as the whole list arrives then.
  const weekMotion = useRowMotion();
  const rowMotion = useRowMotion(8);
  const scrolled = useRef<number | null>(null);
  // Before paint, so a list that arrives already sits at its conflict or today instead of jumping there.
  useLayoutEffect(() => {
    if (empty || scrolled.current === monthKey) return;
    const paged = scrolled.current !== null;
    scrolled.current = monthKey;
    const target = list.current?.querySelector("[data-conflict]") ?? (isCurrentMonth ? list.current?.querySelector("[data-today]") : null);
    if (target) target.scrollIntoView({ block: "start", behavior: "instant" });
    // Without either, a month paged to starts at its first row instead of at the last month's scroll.
    else if (paged) list.current?.querySelector("li")?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [empty, monthKey, isCurrentMonth]);

  const lit = highlighted !== undefined && highlighted.size > 0;
  const isLit = (item: ListItem) =>
    item.kind === "shift" && !!highlighted?.has(item.date) && (!highlightedShiftIds?.size || highlightedShiftIds.has(item.id));
  useEffect(() => {
    if (lit) list.current?.querySelector("[data-new]")?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
  }, [lit]);

  // An empty current month keeps its list, with today's placeholder, unless the user has never added a shift.
  return (
    <MonthSlide month={monthKey} id={`${monthKey}-${jobFilter}-${empty}`}>
      {empty ? (
        data.hasAnyShift ? (
          <EmptyMonth monthName={emptyMonthName} future={isFutureMonth} onAdd={onAdd} />
        ) : (
          <EmptyState
            icon={CalendarPlus}
            title={t("firstShift.prompt.title")}
            message={t("firstShift.prompt.message")}
            action={<Button onClick={onAdd}><Plus className="size-5" aria-hidden />{t("shifts.empty.addShift")}</Button>}
          />
        )
      ) : (
        <div data-testid="schedule-list" ref={list} className="container-outset-card">
          <AnimatePresence initial={false}>
            {groups.map((group) => (
              <motion.section key={group.key} data-week={group.key} {...weekMotion}>
                <WeekHeader group={group} fallbackCurrency={data.currencyOf(null)} />
                <ul className="flex flex-col gap-2">
                  <AnimatePresence initial={false}>
                    {group.items.map((item) => (
                      <motion.li
                        key={`${item.kind}-${item.id}-${item.date}`}
                        {...rowMotion}
                        // A shift just added gets a ring that pulses, then fades away, as the calendar tints its day.
                        className={cn(
                          "relative scroll-mt-20 after:pointer-events-none after:absolute after:inset-0 after:rounded-card after:opacity-0 after:ring-2 after:ring-brand after:transition-opacity after:duration-500",
                          "data-new:after:opacity-100 data-new:after:duration-200 motion-safe:data-new:after:animate-pulse",
                        )}
                        data-new={isLit(item) || undefined}
                        data-conflict={item.kind === "shift" && data.conflicting.has(item.id) ? "" : undefined}
                        data-today={item.date === data.clock.today ? "" : undefined}
                      >
                        <Row item={item} data={data} actions={actions} nextShiftId={nextShiftId} />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </motion.section>
            ))}
          </AnimatePresence>
        </div>
      )}
    </MonthSlide>
  );
}
