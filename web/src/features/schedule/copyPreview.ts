import { analyzeShiftConflicts, computeShiftsInRange, shiftNetPay } from "@payroll";
import { useMemo } from "react";
import { copyRows } from "@/features/shifts/occurrences";
import { browserTimeZone, type PricedShift, usePayrollInput } from "@/features/shifts/pricing";

/** What a copy would earn on one target date, and whether it would overlap an existing shift. */
export type PreviewDay = { net: number; conflict: boolean };
export type CopyPreview = { byDate: ReadonlyMap<string, PreviewDay>; conflictCount: number };

export const NO_PREVIEW: CopyPreview = { byDate: new Map(), conflictCount: 0 };

/**
 * Prices the copies the way the engine will once they are saved: each target gets a stand-in
 * stored shift, priced in the grid range with everything else, so supplements, the wage in
 * force on that date and weekly overtime all apply.
 */
export function useCopyPreview(source: PricedShift | null, targets: readonly string[], range: { start: string; end: string }): CopyPreview {
  const input = usePayrollInput();
  const timeZone = browserTimeZone();
  return useMemo(() => {
    if (!input || !source || targets.length === 0) return NO_PREVIEW;
    const rows = copyRows(source.shift, targets).map((row) => ({ ...row, id: `copy-preview-${row.shift_date}` }));
    const priced = computeShiftsInRange({ ...input, shifts: [...input.shifts, ...rows] as never }, range.start, range.end, timeZone);
    const { conflictingIds } = analyzeShiftConflicts(priced);
    const byDate = new Map<string, PreviewDay>();
    for (const shift of priced) {
      if (shift.shift.id.startsWith("copy-preview-")) byDate.set(shift.shift.shift_date, { net: shiftNetPay(shift), conflict: conflictingIds.has(shift.shift.id) });
    }
    return { byDate, conflictCount: [...byDate.values()].filter((day) => day.conflict).length };
  }, [input, source, targets, range.start, range.end, timeZone]);
}
