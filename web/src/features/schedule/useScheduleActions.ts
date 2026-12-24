import { computeShiftsInRange, partitionConflicts } from "@payroll";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import type { EventRow } from "@/data/reads";
import { sharedMonth } from "@/features/month/store";
import { browserTimeZone, type PricedShift, usePayrollInput } from "@/features/shifts/pricing";
import { useShiftWrites } from "@/features/shifts/useShiftWrites";
import { t } from "@/i18n";
import { confirm, type ConfirmRequest } from "@/ui";
import { canMove, deletionSummary, IDLE, type Interaction, moveTarget, toggled, toggledTarget, withDragged } from "./interaction";
import { shiftsOf } from "./model";
import type { ScheduleData } from "./useScheduleData";

/** One shift is deleted, or excluded when it is a repeat's occurrence; several are deleted together. */
function deleteRequest(shifts: readonly PricedShift[]): ConfirmRequest {
  const summary = deletionSummary(shifts);
  if (shifts.length === 1) {
    return {
      title: summary.recurring ? t("shifts.excludeConfirmTitle") : t("shifts.deleteConfirmTitle"),
      message: summary.recurring ? t("shifts.excludeConfirmMessage") : t("shifts.deleteConfirmMessage"),
      confirmLabel: summary.recurring ? t("shifts.excludeButton") : t("shifts.actions.delete"),
      destructive: true,
    };
  }
  return {
    title: t("shifts.multiDeleteConfirmTitle", summary.count),
    message: [t("shifts.deleteConfirmPluralMessage", summary.count), ...(summary.recurring ? [t("shifts.deleteConfirmRecurringNote")] : [])].join(" "),
    confirmLabel: t("shifts.actions.delete"),
    destructive: true,
  };
}

export type DayOperation = "edit" | "details" | "copy" | "move";

/** The screen's behaviour: what a tap, a drag or a menu choice does, and the writes behind it. */
export function useScheduleActions(data: ScheduleData | null) {
  const writes = useShiftWrites();
  const navigate = useNavigate();
  const [interaction, setInteraction] = useState<Interaction>(IDLE);
  const [busy, setBusy] = useState(false);
  const [daySheet, setDaySheet] = useState<{ date: string; operation: DayOperation | null } | null>(null);
  const [shiftId, setShiftIdState] = useState<string | null>(null);
  const [editOnOpen, setEditOnOpen] = useState(false);
  const setShiftId = useCallback((id: string | null, edit = false) => {
    setShiftIdState(id);
    setEditOnOpen(edit);
  }, []);
  const [eventId, setEventIdState] = useState<string | null>(null);
  const [eventEditOnOpen, setEventEditOnOpen] = useState(false);
  const setEventId = useCallback((id: string | null, edit = false) => {
    setEventIdState(id);
    setEventEditOnOpen(edit);
  }, []);

  const selectable = useCallback((date: string) => (data?.summaries.get(date)?.shiftCount ?? 0) > 0, [data]);
  // A selection survives a month change, as on iOS, so its shifts are priced from the selected
  // dates themselves, not from the month on screen.
  const input = usePayrollInput();
  const timeZone = browserTimeZone();
  const selection = useMemo(() => {
    const dates = interaction.kind === "selecting" ? interaction.dates : [];
    if (!input || dates.length === 0) return { shifts: [], counted: [] };
    const wanted = new Set(dates);
    const range = computeShiftsInRange(input, dates[0]!, dates[dates.length - 1]!, timeZone);
    const { excludedIds } = partitionConflicts(range).analysis;
    const shifts = range.filter((shift) => wanted.has(shift.shift.shift_date));
    return { shifts, counted: shifts.filter((shift) => !excludedIds.has(shift.shift.id)) };
  }, [input, interaction, timeZone]);
  const shiftsOn = useCallback(
    (date: string) => {
      const shown = shiftsOf(data?.byDate.get(date));
      return shown.length > 0 ? shown : selection.shifts.filter((shift) => shift.shift.shift_date === date);
    },
    [data, selection],
  );

  const addOn = useCallback(
    (date: string) => {
      sharedMonth.setPreselectedDate(date);
      void navigate({ to: "/add" });
    },
    [navigate],
  );

  const startCopy = useCallback((source: PricedShift) => {
    setDaySheet(null);
    setShiftId(null);
    setInteraction({ kind: "copying", source, targets: [] });
  }, []);
  const startMove = useCallback((source: PricedShift) => {
    if (!canMove(source)) return;
    setDaySheet(null);
    setShiftId(null);
    setInteraction({ kind: "moving", source });
  }, []);

  const runOperation = useCallback(
    (operation: DayOperation, shift: PricedShift) => {
      setDaySheet(null);
      if (operation === "copy") startCopy(shift);
      else if (operation === "move") startMove(shift);
      else setShiftId(shift.shift.id, operation === "edit");
    },
    [startCopy, startMove, setShiftId],
  );

  /** A day action on a single selected day: acts at once with one candidate, else opens the day to pick. */
  const dayAction = useCallback(
    (date: string, operation: DayOperation) => {
      const candidates = shiftsOn(date).filter((shift) => operation !== "move" || canMove(shift));
      if (candidates.length === 1) runOperation(operation, candidates[0]!);
      else if (candidates.length > 1) setDaySheet({ date, operation });
    },
    [shiftsOn, runOperation],
  );

  const settle = useCallback(async (work: () => boolean | Promise<boolean>) => {
    setBusy(true);
    try {
      return await work();
    } finally {
      setBusy(false);
    }
  }, []);

  const onDay = useCallback(
    (date: string, modifier: boolean) => {
      const hasShifts = selectable(date);
      if (interaction.kind === "copying") return setInteraction(toggledTarget(interaction, date));
      if (interaction.kind === "moving") {
        // A tap while the move saves would move the shift again (handleMoveToDate's isMoving guard).
        if (busy) return;
        const target = moveTarget(interaction.source, date);
        if (!target) return setInteraction(IDLE);
        void settle(() => writes.moveShift(interaction.source.shift.id, target)).then((ok) => ok && setInteraction(IDLE));
        return;
      }
      if (interaction.kind === "selecting") {
        if (hasShifts) setInteraction({ kind: "selecting", dates: toggled(interaction.dates, date) });
        return;
      }
      if (modifier && hasShifts) return setInteraction({ kind: "selecting", dates: [date] });
      const items = data?.byDate.get(date) ?? [];
      if (items.length === 0) return addOn(date);
      // One item opens straight away; the day sheet is for choosing among several (presentDayItems).
      const [only] = items;
      if (items.length === 1 && only) return only.kind === "shift" ? setShiftId(only.shift.shift.id) : setEventId(only.event.id);
      setDaySheet({ date, operation: null });
    },
    [interaction, busy, selectable, data, writes, settle, addOn, setShiftId],
  );

  const sweep = useCallback(
    (visited: string[]) => setInteraction((prev) => ({ kind: "selecting", dates: withDragged(prev.kind === "selecting" ? prev.dates : [], visited, selectable) })),
    [selectable],
  );

  const toggleSelectMode = useCallback(() => setInteraction((prev) => (prev.kind === "selecting" ? IDLE : { kind: "selecting", dates: [] })), []);

  const confirmCopy = useCallback(async () => {
    if (interaction.kind !== "copying") return;
    const { source, targets } = interaction;
    const failed = await settle(async () => {
      const failedDates = await writes.copyShift(source.shift as never, targets);
      if (failedDates.length > 0) setInteraction({ kind: "copying", source, targets: failedDates });
      return failedDates.length === 0;
    });
    if (failed) setInteraction(IDLE);
  }, [interaction, writes, settle]);

  /** Asks the way iOS's delete alert does, then removes the selected days' shifts. */
  const selectedShifts = selection.shifts;
  const deleteSelected = useCallback(async () => {
    // Another device can empty the selected days; then there is nothing to ask about.
    if (selectedShifts.length === 0) return setInteraction(IDLE);
    if (!(await confirm(deleteRequest(selectedShifts)))) return;
    if (await settle(() => writes.deleteShifts(selectedShifts.map((shift) => shift.shift)))) setInteraction(IDLE);
  }, [writes, selectedShifts, settle]);

  /** Delete from a list row, after the same kind of confirmation. */
  const deleteShift = useCallback(
    async (shift: PricedShift) => {
      if (await confirm(deleteRequest([shift]))) await writes.deleteShifts([shift.shift]);
    },
    [writes],
  );

  const deleteEvent = useCallback(
    async (event: EventRow) => {
      const ok = await confirm({ title: t("events.delete.confirm.title"), message: t("events.delete.confirm.message"), confirmLabel: t("events.delete.button"), destructive: true });
      if (ok) await writes.removeEvent(event);
    },
    [writes],
  );

  return {
    writes,
    interaction,
    setInteraction,
    busy,
    daySheet,
    setDaySheet,
    shiftId,
    editOnOpen,
    setShiftId,
    eventId,
    eventEditOnOpen,
    setEventId,
    selectable,
    shiftsOn,
    selectedShifts,
    countedSelection: selection.counted,
    addOn,
    startCopy,
    startMove,
    runOperation,
    dayAction,
    onDay,
    sweep,
    toggleSelectMode,
    confirmCopy,
    deleteSelected,
    deleteShift,
    deleteEvent,
    cancel: () => setInteraction(IDLE),
  };
}
