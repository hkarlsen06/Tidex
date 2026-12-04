import { CalendarDays, List, SquareCheckBig } from "lucide-react";
import { useMemo, useState } from "react";
import { MonthPager } from "@/features/month/MonthPager";
import { monthBounds, useSharedMonth } from "@/features/month/store";
import { currentLocale, t } from "@/i18n";
import { Button, cn, Page, PageHeader, SegmentedControl, SkeletonRows, useMediaQuery } from "@/ui";
import { CalendarGrid } from "./CalendarGrid";
import { NO_PREVIEW, useCopyPreview } from "./copyPreview";
import { DaySheet } from "./DaySheet";
import { canMove } from "./interaction";
import { groupWeeks, listItemsForMonth } from "./model";
import { CELL_MODE_KEY, CELL_MODES, type CellMode, useStoredChoice, VIEW_MODE_KEY, VIEW_MODES, type ViewMode } from "./prefs";
import { ScheduleList } from "./ScheduleList";
import { SelectionBar } from "./SelectionBar";
import { useScheduleActions } from "./useScheduleActions";
import { useScheduleData } from "./useScheduleData";
import { EventDetailsSheet } from "./details/EventDetailsSheet";
import { ShiftDetailsSheet } from "./details/ShiftDetailsSheet";

const SPLIT = "(min-width: 64rem)";

export function ScheduleScreen() {
  const { year, month, isCurrent } = useSharedMonth();
  const data = useScheduleData(year, month);
  const a = useScheduleActions(data);
  const split = useMediaQuery(SPLIT);
  const [viewMode, setViewMode] = useStoredChoice<ViewMode>(VIEW_MODE_KEY, VIEW_MODES, "calendar");
  const [cellMode, setCellMode] = useStoredChoice<CellMode>(CELL_MODE_KEY, CELL_MODES, "hours");
  const [jobFilter, setJobFilter] = useState<string | null>(null);
  const { interaction } = a;

  // Picking dates needs the grid, so a narrow screen shows it until the copy or move ends (iOS does the same).
  const picking = interaction.kind === "copying" || interaction.kind === "moving";
  const view: ViewMode = picking ? "calendar" : viewMode;
  const showCalendar = split || view === "calendar";
  const showList = split || view === "list";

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

  return (
    <Page className="pb-36 md:pb-24">
      <PageHeader
        title={t("tabs.shifts")}
        actions={
          <>
            {!split && (
              <Button
                variant="icon"
                aria-label={view === "calendar" ? t("shifts.viewMode.showList") : t("shifts.viewMode.showCalendar")}
                disabled={picking}
                onClick={() => setViewMode(viewMode === "calendar" ? "list" : "calendar")}
              >
                {view === "calendar" ? <List className="size-6" aria-hidden /> : <CalendarDays className="size-6" aria-hidden />}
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
          </>
        }
      />

      {!data ? (
        <SkeletonRows rows={5} />
      ) : (
        <div className={cn(split && "grid grid-cols-[minmax(0,26rem)_minmax(0,1fr)] items-start gap-8")}>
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
              <CalendarGrid
                days={data.days}
                summaries={data.summaries}
                today={data.clock.today}
                mode={cellMode}
                interaction={interaction}
                preview={interaction.kind === "copying" ? preview : NO_PREVIEW}
                selectable={a.selectable}
                onDay={a.onDay}
                onSweep={a.sweep}
              />
            </section>
          )}
          {showList && (
            <section aria-label={t("shifts.viewMode.showList")}>
              {data.activeJobs.length > 1 && (
                <div className="flex flex-wrap gap-2 pb-1" role="group" aria-label={t("jobs.filterTitle")}>
                  {[{ id: null, name: t("jobs.filterAll") }, ...data.activeJobs].map((job) => (
                    <button
                      key={job.id ?? "all"}
                      type="button"
                      aria-pressed={activeFilter === job.id}
                      onClick={() => setJobFilter(job.id)}
                      className={cn("min-h-11 max-w-48 truncate rounded-full px-4 text-subheadline font-medium", activeFilter === job.id ? "bg-brand text-on-brand" : "bg-surface-2 text-text")}
                    >
                      {job.name}
                    </button>
                  ))}
                </div>
              )}
              <ScheduleList
                groups={groups}
                data={data}
                emptyMonthName={monthName}
                isCurrentMonth={isCurrent}
                onAdd={() => a.addOn(isCurrent ? data.clock.today : monthRange.start)}
                actions={{
                  onOpenShift: (shift) => a.setShiftId(shift.shift.id),
                  onEditShift: (shift) => a.setShiftId(shift.shift.id, true),
                  onCopy: a.startCopy,
                  onMove: a.startMove,
                  onDeleteShift: a.deleteShift,
                  onOpenEvent: (event) => a.setEventId(event.id),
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
        <MonthPager className="pointer-events-auto md:hidden" />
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
      <EventDetailsSheet event={detailEvent} open={detailEvent !== null} onOpenChange={(open) => !open && a.setEventId(null)} />
      {a.writes.sheets}
    </Page>
  );
}
