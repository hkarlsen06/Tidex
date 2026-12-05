import { CalendarDays, CircleAlert, List, ListFilter, Share, SquareCheckBig, TriangleAlert } from "lucide-react";
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useUserSettings } from "@/data/settings";
import { useNeedsWorkSetup } from "@/features/home/useHomeData";
import { FirstShiftPrompt } from "@/features/home/FeaturedCards";
import { WorkSetupPlaceholder } from "@/features/home/WorkSetupPlaceholder";
import { useTabReselect } from "@/app/tabReselect";
import { useMonthSwipe } from "@/features/month/useMonthSwipe";
import { AddShiftButton, MonthPager } from "@/features/month/MonthPager";
import { monthBounds, sharedMonth, useSharedMonth } from "@/features/month/store";
import { currentLocale, t } from "@/i18n";
import { Button, cn, contrastText, Page, PageHeader, parseJobColor, SegmentedControl, SkeletonRows, useIsSplit } from "@/ui";
import { CalendarGrid, workplaceColors } from "./CalendarGrid";
import { NO_PREVIEW, useCopyPreview } from "./copyPreview";
import { DaySheet } from "./DaySheet";
import { headerTotals } from "./headerTotals";
import { canMove } from "./interaction";
import { groupWeeks, listItemsForMonth } from "./model";
import { CELL_MODE_KEY, CELL_MODES, type CellMode, useStoredChoice, VIEW_MODE_KEY, VIEW_MODES, type ViewMode } from "./prefs";
import { MonthHeader } from "./MonthHeader";
import { NextShiftCard } from "./NextShiftCard";
import { nextOf, timedShifts } from "./nextShift";
import { useScheduleLink } from "./link";
import type { ScheduleLink } from "./linkSearch";
import { ScheduleList } from "./ScheduleList";
import { ShareMonth } from "./ShareMonth";
import type { MonthCardInput } from "./shareMonthCard";
import { SelectionBar } from "./SelectionBar";
import { SelectionTip } from "./SelectionTip";
import { useScheduleActions } from "./useScheduleActions";
import { useScheduleData } from "./useScheduleData";
import { useHighlightedShiftIds, useNewlyAddedDates } from "@/features/celebration";
import { EventDetailsSheet } from "./details/EventDetailsSheet";
import { ShiftDetailsSheet } from "./details/ShiftDetailsSheet";

const scrollBehavior = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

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
      <div role="alert" className="mx-auto flex max-w-sm flex-col items-center gap-3 px-6 py-12 text-center">
        <TriangleAlert className="size-12 text-warning" aria-hidden />
        <p className="text-body font-medium text-text">{t("shifts.loadError")}</p>
        <p className="text-subheadline text-text-2">{t("common.error.loadFailed")}</p>
        <button type="button" onClick={onRetry} className="min-h-11 rounded-lg bg-brand/10 px-5 text-subheadline font-medium text-link">
          {t("common.retry")}
        </button>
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

function ScheduleContent({ link }: { link: ScheduleLink }) {
  const { year, month, isCurrent } = useSharedMonth();
  const needsWorkSetup = useNeedsWorkSetup();
  const settings = useUserSettings();
  const data = useScheduleData(year, month);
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

  // Picking dates needs the grid, so a narrow screen shows it until the copy or move ends (iOS does the same).
  const picking = interaction.kind === "copying" || interaction.kind === "moving";
  const view: ViewMode = picking ? "calendar" : viewMode;
  const monthHasConflict = data?.days.some((day) => day.inMonth && data.summaries.get(day.date)?.hasConflict) ?? false;
  const showCalendar = split || view === "calendar";
  const showList = split || view === "list";

  // Tapping the Shifts tab again scrolls a list to the top, and the next tap goes to today (handleTabReselection).
  const topDone = useRef(false);
  const [todayRequest, setTodayRequest] = useState(0);
  useTabReselect("shifts", () => {
    if (showList && !topDone.current) {
      topDone.current = true;
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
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
    const selected = a.selectedShifts.filter((shift) => !data.excluded.has(shift.shift.id));
    const copying = interaction.kind === "copying";
    const inMonth = copying ? new Map([...preview.byDate].filter(([date]) => date >= monthRange.start && date <= monthRange.end)) : null;
    return headerTotals({
      monthShifts,
      selectedShifts: selected,
      selectedCount: interaction.kind === "selecting" ? interaction.dates.length : 0,
      copyPreview: inMonth,
      copyTaxEnabled: copying ? interaction.source.taxEnabled : false,
      jobs: [...data.jobsById.values()],
      fallbackCurrency: data.currencyOf(null),
      now: data.clock.now,
      timeZone: data.clock.timeZone,
    });
  }, [data, monthShifts, a.selectedShifts, interaction, preview, monthRange.start, monthRange.end]);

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

  const detailShift = a.shiftId ? (data?.priced.shifts.find((s) => s.shift.id === a.shiftId) ?? null) : null;
  const detailEvent = a.eventId ? (data?.events.find((e) => e.id === a.eventId) ?? null) : null;

  const sheetDay = a.daySheet;
  const sheetItems = useMemo(() => {
    if (!data || !sheetDay) return [];
    const items = data.byDate.get(sheetDay.date) ?? [];
    if (!sheetDay.operation) return items;
    return items.filter((item) => item.kind === "shift" && (sheetDay.operation !== "move" || canMove(item.shift)));
  }, [data, sheetDay]);
  const operationLabel = { edit: t("shifts.editButton"), details: t("shifts.details"), copy: t("common.copy"), move: t("shifts.move") };

  const singleDate = interaction.kind === "selecting" && interaction.dates.length === 1 ? interaction.dates[0]! : null;

  // Until the jobs load, a form that may give way to the placeholder would only flash.
  if (needsWorkSetup !== false) {
    return (
      <Page>
        <PageHeader title={t("tabs.shifts")} />
        {needsWorkSetup && <WorkSetupPlaceholder />}
      </Page>
    );
  }

  return (
    <Page className="pb-36 md:pb-24">
      <PageHeader
        title={t("tabs.shifts")}
        actions={
          <>
            {!split && (
              <Button
                variant="icon"
                aria-label={[view === "calendar" ? t("shifts.viewMode.showList") : t("shifts.viewMode.showCalendar"), monthHasConflict && t("shifts.accessibility.conflict")].filter(Boolean).join(", ")}
                data-conflict={monthHasConflict || undefined}
                disabled={picking}
                className={cn("relative", monthHasConflict && "text-warning")}
                onClick={() => setViewMode(viewMode === "calendar" ? "list" : "calendar")}
              >
                {view === "calendar" ? <List className="size-6" aria-hidden /> : <CalendarDays className="size-6" aria-hidden />}
                {monthHasConflict && <CircleAlert className="absolute end-1 top-1 size-3 fill-warning text-surface" aria-hidden />}
              </Button>
            )}
            {showCalendar && (
              <Button variant="icon" aria-label={t("shifts.shareMonthTitle")} disabled={picking || !data} onClick={shareMonth}>
                <Share className="size-6" aria-hidden />
              </Button>
            )}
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
            <MonthPager className="ms-2 hidden w-72 md:flex" />
            <AddShiftButton className="hidden md:grid" />
          </>
        }
      />

      {!data ? (
        <SkeletonRows rows={5} />
      ) : (
        // Near 1024 px the calendar gives up width first: a list row with its actions needs about 20rem.
        <div className={cn(split && "grid grid-cols-[minmax(0,26rem)_minmax(20rem,1fr)] items-start gap-8")}>
          {showCalendar && (
            <section aria-label={t("shifts.viewMode.showCalendar")} className={cn(split && "sticky top-4")}>
              <div className="mb-3 w-full max-w-xs">
                <SegmentedControl
                  value={cellMode}
                  onValueChange={setCellMode}
                  aria-label={t("shifts.calendar.toggle.hours")}
                  options={[
                    { value: "hours", label: t("shifts.calendar.toggle.hours") },
                    { value: "money", label: t("shifts.calendar.toggle.earnings") },
                  ]}
                />
              </div>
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
              {selectionTip === "new" && interaction.kind === "idle" && monthShifts.length > 0 && <SelectionTip onDismiss={() => setSelectionTip("dismissed")} />}
              {isCurrent && <NextShiftCard shifts={monthAll} onOpen={(shift) => a.setShiftId(shift.shift.id)} />}
              {!data.hasAnyShift && !split && (
                <div className="mt-6">
                  <FirstShiftPrompt />
                </div>
              )}
            </section>
          )}
          {showList && (
            <section aria-label={t("shifts.viewMode.showList")}>
              {data.activeJobs.length > 1 && (
                <div className="flex flex-col gap-1.5 pb-1" role="group" aria-label={t("jobs.filterTitle")}>
                  <span className="flex items-center gap-1 text-footnote font-medium text-text-2">
                    <ListFilter className="size-3.5 text-text-3" aria-hidden />
                    {t("jobs.filterTitle")}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {[{ id: null, name: t("jobs.filterAll"), color: null }, ...data.activeJobs].map((job) => {
                      const selected = activeFilter === job.id;
                      const hex = parseJobColor(job.color);
                      return (
                        <button
                          key={job.id ?? "all"}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setJobFilter(job.id)}
                          style={hex ? { background: hex, color: contrastText(hex) } : undefined}
                          className={cn(
                            "min-h-11 max-w-48 truncate rounded-full px-4 text-subheadline font-semibold",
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
                monthKey={`${year}-${month}`}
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

      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.5rem)] z-30 flex flex-col items-center gap-2 px-4 md:bottom-4 md:start-60 lg:start-66">
        {interaction.kind !== "idle" && (
          <SelectionBar
            key={interaction.kind === "selecting" ? interaction.dates.join() : interaction.kind}
            interaction={interaction}
            selectedShifts={a.selectedShifts}
            day={singleDate ? { onEdit: () => a.dayAction(singleDate, "edit"), onDetails: () => a.dayAction(singleDate, "details"), onCopy: () => a.dayAction(singleDate, "copy"), onMove: () => a.dayAction(singleDate, "move") } : null}
            preview={preview}
            busy={a.busy}
            onCancel={a.cancel}
            onDelete={a.deleteSelected}
            onConfirmCopy={a.confirmCopy}
          />
        )}
        <div className="pointer-events-auto flex w-full max-w-sm items-center gap-2 md:hidden">
          <MonthPager className="min-w-0 flex-1" />
          <AddShiftButton />
        </div>
      </div>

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
