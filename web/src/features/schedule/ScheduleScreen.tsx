import { ListFilter, Share, SquareCheckBig, TriangleAlert } from "lucide-react";
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { BottomDock } from "@/app/BottomDock";
import { useUserSettings } from "@/data/settings";
import { useNeedsWorkSetup } from "@/features/home/useHomeData";
import { FirstShiftPrompt } from "@/features/home/FeaturedCards";
import { WorkSetupPlaceholder } from "@/features/home/WorkSetupPlaceholder";
import { useTabReselect } from "@/app/tabReselect";
import { useMonthSwipe } from "@/features/month/useMonthSwipe";
import { AddShiftButton, MonthPager } from "@/features/month/MonthPager";
import { monthBounds, sharedMonth, useSharedMonth } from "@/features/month/store";
import { currentLocale, t } from "@/i18n";
import { monthGridDays } from "@/features/shifts/dates";
import { Button, cn, contrastText, Page, PageHeader, parseJobColor, Skeleton, useIsSplit } from "@/ui";
import { useChangedOnce } from "@/ui/motion";
import { Collapse } from "@/ui/Collapse";
import { CalendarGrid, workplaceColors } from "./CalendarGrid";
import { ControlSlot } from "./ControlSlot";
import { NO_PREVIEW, useCopyPreview } from "./copyPreview";
import { DaySheet } from "./DaySheet";
import { headerTotals } from "./headerTotals";
import { canMove, slotContent } from "./interaction";
import { buildDayItems, groupWeeks, listItemsForMonth } from "./model";
import { CELL_MODE_KEY, CELL_MODES, type CellMode, useStoredChoice, VIEW_MODE_KEY, VIEW_MODES, type ViewMode } from "./prefs";
import { MonthHeader } from "./MonthHeader";
import { NextShiftCard } from "./NextShiftCard";
import { nextOf, timedShifts } from "./nextShift";
import { useScheduleLink } from "./link";
import type { ScheduleLink } from "./linkSearch";
import { ScheduleList } from "./ScheduleList";
import { ShareMonth } from "./ShareMonth";
import type { MonthCardInput } from "./shareMonthCard";
import { SelectionTip } from "./SelectionTip";
import { useScheduleActions } from "./useScheduleActions";
import { useScheduleData } from "./useScheduleData";
import { ViewModeToggle } from "./ViewModeToggle";
import { useHighlightedShiftIds, useNewlyAddedDates } from "@/features/celebration";
import { EventDetailsSheet } from "./details/EventDetailsSheet";
import { ShiftDetailsSheet } from "./details/ShiftDetailsSheet";
import { scrollBehavior } from "@/ui/scrollBehavior";


/** The Schedule tab (ShiftsView): the month as a calendar and a list, with day, selection, copy and move actions. */
export function ScheduleScreen({ link }: { link: ScheduleLink }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <ScheduleErrorBoundary key={attempt} onRetry={() => setAttempt((n) => n + 1)}>
      <ScheduleContent link={link} />
    </ScheduleErrorBoundary>
  );
}

/** The error view (ShiftsView errorView): a month that failed to load, with a way to try again. */
function ScheduleError({ onRetry }: { onRetry: () => void }) {
  return (
    <Page>
      <PageHeader title={t("tabs.shifts")} />
      <div role="alert" className="mx-auto flex max-w-sm animate-rise-in flex-col items-center gap-3 px-6 py-12 text-center">
        <TriangleAlert className="size-12 text-warning" aria-hidden />
        <p className="text-body font-medium text-text">{t("shifts.loadError")}</p>
        <p className="text-subheadline text-text-2">{t("common.error.loadFailed")}</p>
        <Button variant="secondary" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      </div>
    </Page>
  );
}

class ScheduleErrorBoundary extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  render() {
    return this.state.failed ? <ScheduleError onRetry={this.props.onRetry} /> : this.props.children;
  }
}

/**
 * A side-by-side pane that scrolls on its own, to the window's bottom edge. The 8 px it reaches past
 * its column on each side keeps the rings of today, a selection and focus from being cut off. Content
 * scrolling past its top and bottom fades out over that padding instead of being cut off at a hard edge.
 */
const pane =
  "-mx-2 -mt-2 overflow-y-auto px-2 pt-2 pb-8 [mask-image:linear-gradient(to_bottom,transparent,black_0.5rem,black_calc(100%-1.5rem),transparent)]";

/** The grid of two panes side by side. The calendar gives up width first near 1024 px: a list row with its menu, a Today chip and an excluded note needs about 22rem. */
const splitGrid = "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(22rem,1fr)] grid-rows-1 gap-6 xl:gap-8";

/** The screen's shape while the month loads, so the calendar, the list or both take their place without a jump. */
function ScheduleSkeleton({ weeks, calendar, list, split }: { weeks: number; calendar: boolean; list: boolean; split: boolean }) {
  return (
    <div role="status" aria-label={t("common.loading")} className={cn(split && splitGrid)}>
      {calendar && (
        <div aria-hidden>
          <Skeleton className="mb-2 h-7 w-28" />
          <div className="max-md:-mx-2">
            <div className="pb-1 text-caption">&nbsp;</div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: weeks * 7 }, (_, i) => (
                <Skeleton key={i} className="cal-cell rounded-sm" />
              ))}
            </div>
          </div>
        </div>
      )}
      {list && (
        <div aria-hidden className="flex flex-col gap-2 pt-4">
          <Skeleton className="mx-1 mb-1 h-5 w-20" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-[4.25rem] rounded-card" />
          ))}
        </div>
      )}
    </div>
  );
}

function ScheduleContent({ link }: { link: ScheduleLink }) {
  const { year, month, isCurrent } = useSharedMonth();
  const needsWorkSetup = useNeedsWorkSetup();
  const settings = useUserSettings();
  const data = useScheduleData(year, month);
  // Content that takes the skeleton's place fades in; content that was there from the start doesn't.
  const [fadesIn] = useState(() => needsWorkSetup !== false || !data);
  const a = useScheduleActions(data);
  const newlyAdded = useNewlyAddedDates();
  const highlightedShiftIds = useHighlightedShiftIds();
  const split = useIsSplit();
  const swipe = useMonthSwipe();
  const [viewMode, setViewMode] = useStoredChoice<ViewMode>(VIEW_MODE_KEY, VIEW_MODES, "calendar");
  const [cellMode, setCellMode] = useStoredChoice<CellMode>(CELL_MODE_KEY, CELL_MODES, "hours");
  const [jobFilter, setJobFilter] = useState<string | null>(null);
  const [selectionTip, setSelectionTip] = useStoredChoice("shiftSelectionTip", ["new", "dismissed"] as const, "new");
  const [sharingMonth, setSharingMonth] = useState(false);
  const [sharedCard, setSharedCard] = useState<MonthCardInput | null>(null);
  const { interaction } = a;
  useScheduleLink(link, data, year, month, { shift: (id) => a.setShiftId(id), day: (date) => a.setDaySheet({ date, operation: null }) });

  // The first selection teaches what the tip says (selectionTip.invalidate(.actionPerformed)).
  const selectedCount = interaction.kind === "selecting" ? interaction.dates.length : 0;
  useEffect(() => {
    if (selectedCount > 0) setSelectionTip("dismissed");
  }, [selectedCount, setSelectionTip]);

  // A tap on bare page clears the selection, as the background layer does on iOS. It waits for the
  // click, which a touch scroll never sends, and skips a press that closes a dialog or popover.
  const cancel = a.cancel;
  useEffect(() => {
    if (selectedCount === 0) return;
    const bare = (target: EventTarget | null) =>
      target instanceof Element &&
      target.isConnected &&
      !target.closest('button, a, input, select, textarea, label, [role="menu"], [role="listbox"], [data-testid="calendar"], [data-testid="selection-bar"]');
    let pressedBare = false;
    const press = (event: PointerEvent) => {
      pressedBare = bare(event.target) && !document.querySelector('[role="dialog"], [role="alertdialog"]');
    };
    const click = (event: MouseEvent) => {
      if (pressedBare && bare(event.target)) cancel();
      pressedBare = false;
    };
    document.addEventListener("pointerdown", press);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("click", click);
    };
  }, [selectedCount, cancel]);

  // Escape does what a tap on bare page does, and more: it also ends a select mode, a copy and a move.
  const active = interaction.kind !== "idle";
  const busy = a.busy;
  useEffect(() => {
    if (!active || busy) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape belongs to an open dialog or menu first.
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      cancel();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [active, busy, cancel]);

  // Picking and selecting dates need the grid, so a narrow screen shows it until that ends (iOS does the same for copy and move).
  const picking = interaction.kind === "copying" || interaction.kind === "moving";
  const view: ViewMode = active ? "calendar" : viewMode;
  const monthHasConflict = data?.days.some((day) => day.inMonth && data.summaries.get(day.date)?.hasConflict) ?? false;
  const showCalendar = split || view === "calendar";
  const showList = split || view === "list";
  // On a narrow screen the view that takes over fades in, though not when the page first shows.
  const viewEnters = useChangedOnce(view) && !split && "animate-fade-in";

  // Tapping the Shifts tab again scrolls a list to the top, and the next tap goes to today (handleTabReselection).
  const topDone = useRef(false);
  const listPane = useRef<HTMLElement>(null);
  const [todayRequest, setTodayRequest] = useState(0);
  useTabReselect("shifts", () => {
    if (showList && !topDone.current) {
      topDone.current = true;
      (split ? listPane.current : window)?.scrollTo({ top: 0, behavior: scrollBehavior() });
      return;
    }
    topDone.current = false;
    sharedMonth.goToCurrent();
    setTodayRequest((n) => n + 1);
  });
  const loaded = Boolean(data);
  useEffect(() => {
    if (todayRequest === 0 || !isCurrent || !loaded) return;
    document.querySelector("[data-today]")?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
  }, [todayRequest, isCurrent, loaded]);

  const preview = useCopyPreview(
    interaction.kind === "copying" ? interaction.source : null,
    interaction.kind === "copying" ? interaction.targets : [],
    data?.range ?? { start: "", end: "" },
  );

  const monthRange = monthBounds(year, month);
  const activeFilter = data?.activeJobs.some((job) => job.id === jobFilter) ? jobFilter : null;
  const groups = useMemo(() => {
    if (!data) return [];
    const items = listItemsForMonth(data.byDate, monthRange, { jobId: activeFilter, today: isCurrent ? data.clock.today : null });
    return groupWeeks(items, { excluded: data.excluded, currencyOf: data.currencyOf });
  }, [data, monthRange.start, monthRange.end, activeFilter, isCurrent]);

  const monthName = new Intl.DateTimeFormat(currentLocale(), { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));

  const isFutureMonth = monthRange.start > (data?.clock.today ?? "");
  const colors = useMemo(() => workplaceColors(data?.activeJobs ?? [], settings?.calendar_content_color_style), [data?.activeJobs, settings?.calendar_content_color_style]);
  const monthAll = useMemo(() => data?.priced.shifts.filter((s) => s.shift.shift_date >= monthRange.start && s.shift.shift_date <= monthRange.end) ?? [], [data, monthRange.start, monthRange.end]);
  const monthShifts = useMemo(() => monthAll.filter((s) => !data?.excluded.has(s.shift.id)), [monthAll, data]);
  const nextShiftId = useMemo(() => (isCurrent ? (nextOf(timedShifts(monthAll), data?.clock.now.getTime() ?? 0)?.shift.shift.id ?? null) : null), [isCurrent, monthAll, data?.clock.now]);
  const totals = useMemo(() => {
    if (!data) return null;
    const copying = interaction.kind === "copying";
    const inMonth = copying ? new Map([...preview.byDate].filter(([date]) => date >= monthRange.start && date <= monthRange.end)) : null;
    return headerTotals({
      monthShifts,
      selectedShifts: a.countedSelection,
      selectedCount: interaction.kind === "selecting" ? interaction.dates.length : 0,
      copyPreview: inMonth,
      copyRepriced: preview.repriced,
      copyTaxEnabled: copying ? interaction.source.taxEnabled : false,
      jobs: [...data.jobsById.values()],
      fallbackCurrency: data.currencyOf(null),
      now: data.clock.now,
      timeZone: data.clock.timeZone,
    });
  }, [data, monthShifts, a.countedSelection, interaction, preview, monthRange.start, monthRange.end]);

  // The image shows the month as it stands when Share opens, whatever is selected or being copied,
  // and stays fixed while the sheet is open so a sync or a clock tick doesn't redraw it.
  const shareMonth = () => {
    if (!data) return;
    const { currency, primary, secondary } = headerTotals({
      monthShifts,
      selectedShifts: [],
      selectedCount: 0,
      copyPreview: null,
      copyTaxEnabled: false,
      jobs: [...data.jobsById.values()],
      fallbackCurrency: data.currencyOf(null),
      now: data.clock.now,
      timeZone: data.clock.timeZone,
    });
    setSharedCard({ year, month, days: data.days, summaries: data.summaries, today: data.clock.today, totals: { currency, primary, secondary } });
    setSharingMonth(true);
  };

  // A selected day of another month is not among the shown shifts, so the selection is searched too.
  const detailShift = a.shiftId ? ([...(data?.priced.shifts ?? []), ...a.selectedShifts].find((s) => s.shift.id === a.shiftId) ?? null) : null;
  const detailEvent = a.eventId ? (data?.events.find((e) => e.id === a.eventId) ?? null) : null;

  const sheetDay = a.daySheet;
  const sheetItems = useMemo(() => {
    if (!data || !sheetDay) return [];
    const items =
      data.byDate.get(sheetDay.date) ??
      buildDayItems(a.shiftsOn(sheetDay.date), [], { start: sheetDay.date, end: sheetDay.date }).get(sheetDay.date) ??
      [];
    if (!sheetDay.operation) return items;
    return items.filter((item) => item.kind === "shift" && (sheetDay.operation !== "move" || canMove(item.shift)));
  }, [data, sheetDay, a.shiftsOn]);
  const operationLabel = { edit: t("shifts.editButton"), details: t("shifts.details"), copy: t("common.copy"), move: t("shifts.move") };

  const slot = (
    <ControlSlot
      content={slotContent(interaction, showCalendar)}
      cellMode={cellMode}
      onCellMode={setCellMode}
      selectedShifts={a.selectedShifts}
      copyConflicts={preview.conflictCount}
      busy={a.busy}
      onDayAction={a.dayAction}
      onCancel={a.cancel}
      onDelete={a.deleteSelected}
      onFinishCopy={a.confirmCopy}
    />
  );
  const idle = interaction.kind === "idle";
  const showTip = selectionTip === "new" && idle && monthShifts.length > 0;

  const skeleton = <ScheduleSkeleton weeks={monthGridDays(year, month).length / 7} calendar={showCalendar} list={showList} split={split} />;

  // Until the jobs load, the skeleton stands in for both the screen and the placeholder that may replace it.
  if (needsWorkSetup !== false) {
    return (
      <Page>
        <PageHeader title={t("tabs.shifts")} />
        {needsWorkSetup ? (
          <div className="animate-fade-in">
            <WorkSetupPlaceholder />
          </div>
        ) : (
          skeleton
        )}
      </Page>
    );
  }

  return (
    // Side by side, the page stays put under its title and each pane scrolls on its own, like the iPad layout.
    <Page className="lg:flex lg:h-[calc(100dvh-var(--banner-h,0px))] lg:flex-col lg:pb-0 lg:max-xl:px-6">
      <PageHeader
        title={t("tabs.shifts")}
        actions={
          <>
            {/* The list has no Share, as on iOS. It keeps its place there, so the button beside it stays put. */}
            <span className={cn("transition-[opacity,visibility]", showCalendar ? "duration-200 ease-out" : "invisible opacity-0 duration-150 ease-in")}>
              <Button variant="icon" aria-label={t("shifts.shareMonthTitle")} disabled={picking || !data || !showCalendar} onClick={shareMonth}>
                <Share className="size-6" aria-hidden />
              </Button>
            </span>
            <Button
              variant="icon"
              aria-label={t("shifts.accessibility.toggleSelection")}
              aria-pressed={interaction.kind === "selecting"}
              className={cn(interaction.kind === "selecting" && "bg-brand/12 text-link")}
              disabled={picking}
              onClick={a.toggleSelectMode}
            >
              <SquareCheckBig className="size-6" aria-hidden />
            </Button>
            <MonthPager className="ms-2 hidden w-72 lg:flex" />
            <AddShiftButton className="hidden lg:grid" />
          </>
        }
      />

      {!data ? (
        skeleton
      ) : (
        // The panes split evenly, as on iPad.
        <div className={cn(split && splitGrid, fadesIn && "animate-fade-in")}>
          {showCalendar && (
            <section aria-label={t("shifts.viewMode.showCalendar")} className={cn(split && pane, viewEnters)}>
              {totals && <MonthHeader totals={totals} />}
              <div {...swipe}>
                <CalendarGrid
                  days={data.days}
                  summaries={data.summaries}
                  today={data.clock.today}
                  mode={cellMode}
                  jobColors={colors}
                  interaction={interaction}
                  preview={interaction.kind === "copying" ? preview : NO_PREVIEW}
                  selectable={a.selectable}
                  onDay={a.onDay}
                  onSweep={a.sweep}
                  highlighted={newlyAdded}
                />
              </div>
              {split && <div className="mt-3">{slot}</div>}
              {/* The tip, the next shift and the first-shift prompt make room as they come and go, so nothing under them jumps. */}
              <Collapse open={showTip}>
                <div className="pt-4">
                  <SelectionTip onDismiss={() => setSelectionTip("dismissed")} />
                </div>
              </Collapse>
              <Collapse open={isCurrent && idle && !showTip}>
                <NextShiftCard shifts={data.priced.shifts} onOpen={(shift) => a.setShiftId(shift.shift.id)} />
              </Collapse>
              <Collapse open={!data.hasAnyShift && !split}>
                <div className="pt-6">
                  <FirstShiftPrompt />
                </div>
              </Collapse>
            </section>
          )}
          {showList && (
            <section ref={listPane} aria-label={t("shifts.viewMode.showList")} className={cn(split && pane, viewEnters)}>
              {data.activeJobs.length > 1 && (
                <div className="flex flex-col gap-1.5 pb-1" role="group" aria-label={t("jobs.filterTitle")}>
                  <span className="flex items-center gap-1 text-footnote font-medium text-text-2">
                    <ListFilter className="size-3.5 text-text-3" aria-hidden />
                    {t("jobs.filterTitle")}
                  </span>
                  {/* One scrolling row, as on iOS, padded so the selected chip's ring isn't clipped. */}
                  <div className="-m-1 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
                    {[{ id: null, name: t("jobs.filterAll"), color: null }, ...data.activeJobs].map((job) => {
                      const selected = activeFilter === job.id;
                      const hex = parseJobColor(job.color);
                      return (
                        <button
                          key={job.id ?? "all"}
                          dir="auto"
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setJobFilter(job.id)}
                          style={hex ? { background: hex, color: contrastText(hex) } : undefined}
                          className={cn(
                            "pressable h-8 max-w-48 shrink-0 truncate rounded-full px-3 text-footnote font-semibold",
                            hex ? (selected ? "ring-2 ring-text" : "") : selected ? "bg-brand text-on-brand" : "bg-surface-2 text-text",
                          )}
                        >
                          {job.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <ScheduleList
                groups={groups}
                data={data}
                emptyMonthName={monthName}
                isCurrentMonth={isCurrent}
                isFutureMonth={isFutureMonth}
                nextShiftId={nextShiftId}
                monthKey={year * 12 + month}
                jobFilter={activeFilter}
                onAdd={() => a.addOn(isCurrent ? data.clock.today : monthRange.start)}
                highlighted={newlyAdded}
                highlightedShiftIds={highlightedShiftIds}
                actions={{
                  onOpenShift: (shift) => a.setShiftId(shift.shift.id),
                  onEditShift: (shift) => a.setShiftId(shift.shift.id, true),
                  onCopy: a.startCopy,
                  onMove: a.startMove,
                  onDeleteShift: a.deleteShift,
                  onOpenEvent: (event) => a.setEventId(event.id),
                  onEditEvent: (event) => a.setEventId(event.id, true),
                  onDeleteEvent: a.deleteEvent,
                  onAddOn: a.addOn,
                }}
              />
            </section>
          )}
        </div>
      )}

      {!split && (
        <>
          <div className="pb-dock" aria-hidden />
          <BottomDock>
            {slot}
            <div className="flex items-center gap-2">
              <ViewModeToggle view={view} hasConflict={monthHasConflict} disabled={active} onToggle={() => setViewMode(viewMode === "calendar" ? "list" : "calendar")} />
              <MonthPager className="min-w-0 flex-1" />
              <AddShiftButton />
            </div>
          </BottomDock>
        </>
      )}
      <p className="sr-only" aria-live="polite" data-testid="selection-announcement">
        {selectedCount > 0 ? t("common.accessibility.selectedCount", selectedCount) : ""}
      </p>

      {data && (
        <DaySheet
          date={sheetDay?.date ?? null}
          items={sheetItems}
          data={data}
          heading={sheetDay?.operation ? operationLabel[sheetDay.operation] : undefined}
          onShift={(shift) => (sheetDay?.operation ? a.runOperation(sheetDay.operation, shift) : (a.setDaySheet(null), a.setShiftId(shift.shift.id)))}
          onEvent={(event) => (a.setDaySheet(null), a.setEventId(event.id))}
          onOpenChange={(open) => !open && a.setDaySheet(null)}
        />
      )}
      <ShiftDetailsSheet
        shift={detailShift}
        open={detailShift !== null}
        onOpenChange={(open) => !open && a.setShiftId(null)}
        onCopy={a.startCopy}
        onMove={a.startMove}
        startInEditMode={a.editOnOpen}
      />
      <EventDetailsSheet event={detailEvent} open={detailEvent !== null} onOpenChange={(open) => !open && a.setEventId(null)} startInEditMode={a.eventEditOnOpen} />
      {sharedCard && <ShareMonth open={sharingMonth} onOpenChange={setSharingMonth} card={sharedCard} />}
      {a.writes.sheets}
    </Page>
  );
}
