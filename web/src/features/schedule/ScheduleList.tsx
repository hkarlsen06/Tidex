import { ArrowRightLeft, CalendarClock, CalendarPlus, Copy, Ellipsis, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/react/menu";
import { type ReactNode, useEffect, useRef } from "react";
import type { EventRow as EventData } from "@/data/reads";
import { canMove } from "./interaction";
import { currentLocale, t } from "@/i18n";
import { formatDate } from "@/features/shifts/dates";
import type { PricedShift } from "@/features/shifts/pricing";
import { Button, cn, EmptyState, formatMoney } from "@/ui";
import type { ListItem, WeekGroup } from "./model";
import { NextShiftCountdown } from "./NextShiftCard";
import { EventRow, ShiftRow } from "./rows";
import { type ScheduleData, shiftFlags } from "./useScheduleData";
import { scrollBehavior } from "@/ui/scrollBehavior";
import { popupPanel } from "@/ui/popup";

export type RowActions = {
  onOpenShift: (shift: PricedShift) => void;
  onEditShift: (shift: PricedShift) => void;
  onCopy: (shift: PricedShift) => void;
  onMove: (shift: PricedShift) => void;
  onDeleteShift: (shift: PricedShift) => void;
  onOpenEvent: (event: EventData) => void;
  onEditEvent?: (event: EventData) => void;
  onDeleteEvent: (event: EventData) => void;
  onAddOn: (date: string) => void;
};

// No colour here: a row is text-text or text-danger, and with both classes the stylesheet order would pick one.
const menuItem = "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-body data-highlighted:bg-text/6";
const iconButton = "grid size-9 place-items-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text";

type Entry = { label: string; icon: ReactNode; run: () => void; destructive?: boolean };

/**
 * The row's actions as buttons while a mouse hovers the row or focus is in it. Touch screens and
 * narrow rows get a menu instead, and every action is also in the details sheet.
 */
function RowActionsMenu({ entries, name }: { entries: Entry[]; name: string }) {
  return (
    <div className="flex items-center gap-0.5 pe-1" data-testid="row-actions">
      <div className="hidden items-center @md:group-focus-within:flex @md:group-hover:flex">
        {entries.map((entry) => (
          <button key={entry.label} type="button" className={cn(iconButton, entry.destructive && "hover:text-danger")} aria-label={`${entry.label}: ${name}`} title={entry.label} onClick={entry.run}>
            {entry.icon}
          </button>
        ))}
      </div>
      <Menu>
        <MenuTrigger aria-label={`${t("shifts.details.more")}: ${name}`} className="grid size-11 place-items-center rounded-full text-text-2 hover:bg-surface-2 data-open:bg-surface-2 @md:pointer-fine:hidden">
          <Ellipsis className="size-5" aria-hidden />
        </MenuTrigger>
        <MenuContent align="end" className={cn(popupPanel, "min-w-48")}>
          {entries.map((entry) => (
            <MenuItem key={entry.label} className={cn(menuItem, entry.destructive ? "text-danger" : "text-text")} onSelect={entry.run}>
              <MenuItemIcon>{entry.icon}</MenuItemIcon>
              {entry.label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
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
    { label: t("shifts.editButton"), icon: <Pencil className={icon} aria-hidden />, run: () => (actions.onEditEvent ?? actions.onOpenEvent)(event) },
    { label: t("shifts.actions.delete"), icon: <Trash2 className={icon} aria-hidden />, run: () => actions.onDeleteEvent(event), destructive: true },
  ];
}

function WeekHeader({ group, fallbackCurrency }: { group: WeekGroup; fallbackCurrency: string }) {
  const label = `${t("shifts.weekLabel")} ${group.weekNumber}`;
  const total = (group.gross.length > 0 ? group.gross : [{ amount: 0, currency: fallbackCurrency }]).map((g) => formatMoney(g.amount, g.currency)).join(" + ");
  return (
    <h3 className="flex items-center justify-between px-1 pt-4 pb-1 text-subheadline font-semibold" aria-label={t("shifts.accessibility.weekTotal", label, total)}>
      <span><span className="font-medium text-text-2">{t("shifts.weekLabel")}</span> <span className="text-text">{group.weekNumber}</span></span>
      <span className="tabular-nums text-text" data-testid="week-total">{total}</span>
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
      className="flex min-h-[4.25rem] w-full items-center justify-between gap-3 rounded-card border-2 border-brand bg-surface px-4 py-2.5 text-start"
    >
      <span className="text-body font-medium text-text-3">{formatDate(date, { weekday: "short" })} · {formatDate(date, { day: "numeric", month: "short" })}</span>
      <span aria-hidden className="h-5 w-20 rounded-xs bg-text-3/30" />
    </button>
  );
}

function Row({ item, data, actions, nextShiftId }: { item: ListItem; data: ScheduleData; actions: RowActions; nextShiftId: string | null }) {
  if (item.kind === "today") return <TodayPlaceholder date={item.date} onAdd={() => actions.onAddOn(item.date)} />;
  if (item.kind === "event") {
    const name = item.event.note;
    return (
      <EventRow event={item.event} date={item.date} today={item.date === data.clock.today} onOpen={() => actions.onOpenEvent(item.event)} actions={<RowActionsMenu name={name} entries={eventEntries(item.event, actions)} />} />
    );
  }
  const name = formatDate(item.shift.shift.shift_date, { weekday: "long", day: "numeric", month: "long" });
  return (
    <>
      <ShiftRow shift={item.shift} flags={shiftFlags(data, item.shift)} onOpen={() => actions.onOpenShift(item.shift)} actions={<RowActionsMenu name={name} entries={shiftEntries(item.shift, actions)} />} />
      {item.shift.shift.id === nextShiftId && <NextShiftCountdown shift={item.shift} />}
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
  /** Changes with the displayed month, which restarts the arrival scroll. */
  monthKey: string;
  onAdd: () => void;
  /** Dates whose shifts pulse for a few seconds, as the calendar does. */
  highlighted?: ReadonlySet<string>;
  /** When not empty, only these shifts pulse on those dates. */
  highlightedShiftIds?: ReadonlySet<string>;
}) {
  const hasRows = groups.some((group) => group.items.some((item) => item.kind !== "today"));
  const empty = !hasRows && (!data.hasAnyShift || !isCurrentMonth);
  const list = useRef<HTMLDivElement>(null);
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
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
  if (empty) {
    if (!data.hasAnyShift) {
      return (
        <EmptyState
          icon={CalendarPlus}
          title={t("firstShift.prompt.title")}
          message={t("firstShift.prompt.message")}
          action={<Button onClick={onAdd}><Plus className="size-5" aria-hidden />{t("shifts.empty.addShift")}</Button>}
        />
      );
    }
    return <EmptyMonth monthName={emptyMonthName} future={isFutureMonth} onAdd={onAdd} />;
  }
  return (
    <div data-testid="schedule-list" ref={list}>
      {groups.map((group) => (
        <section key={group.key} data-week={group.key}>
          <WeekHeader group={group} fallbackCurrency={data.currencyOf(null)} />
          <ul className="flex flex-col gap-2">
            {group.items.map((item) => (
              <li
                key={`${item.kind}-${item.id}-${item.date}`}
                className={cn("scroll-mt-20", isLit(item) && "rounded-card ring-2 ring-brand motion-safe:animate-pulse")}
                data-new={isLit(item) || undefined}
                data-conflict={item.kind === "shift" && data.conflicting.has(item.id) ? "" : undefined}
                data-today={item.date === data.clock.today ? "" : undefined}
              >
                <Row item={item} data={data} actions={actions} nextShiftId={nextShiftId} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
