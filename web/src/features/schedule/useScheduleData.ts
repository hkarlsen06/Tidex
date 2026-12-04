import { useMemo } from "react";
import { type JobRow, useEvents, useJobs, useRecurringShifts, useShifts } from "@/data/reads";
import { useUserSettings } from "@/data/settings";
import { monthGridDays, gridRange } from "@/features/shifts/dates";
import { notesOf } from "@/features/shifts/occurrences";
import { type PricedShift, useClock, usePricedRange } from "@/features/shifts/pricing";
import { DEFAULT_CURRENCY } from "@/ui/currency";
import type { ShiftRowFlags } from "./rows";
import { buildDayItems, type DayItem, summarizeDay, type DaySummary } from "./model";

/** Everything the schedule shows for one displayed month, built once from the engine's priced grid range. */
export function useScheduleData(year: number, month: number) {
  const jobs = useJobs();
  const events = useEvents();
  const stored = useShifts();
  const patterns = useRecurringShifts();
  const settings = useUserSettings();
  const clock = useClock();
  const days = useMemo(() => monthGridDays(year, month), [year, month]);
  const range = useMemo(() => gridRange(days), [days]);
  const priced = usePricedRange(range.start, range.end);

  return useMemo(() => {
    if (!priced || !jobs || !events || !stored || !patterns) return null;
    const jobsById = new Map<string, JobRow>(jobs.map((job) => [job.id, job]));
    const activeJobs = jobs.filter((job) => job.archived_at == null && job.deleted_at == null);
    const defaultJob = activeJobs.find((job) => job.is_default);
    const fallbackCurrency = settings?.currency ?? defaultJob?.currency ?? DEFAULT_CURRENCY.value;
    const currencyOf = (jobId: string | null) => (jobId ? jobsById.get(jobId)?.currency : undefined) ?? fallbackCurrency;
    // Colours carry no meaning for a screen reader, so a day with several jobs names its workplaces.
    const workplaceOf = (jobId: string | null) => (activeJobs.length > 1 ? (jobsById.get(jobId ?? defaultJob?.id ?? "")?.name || null) : null);
    const { excludedIds, conflictingIds } = priced.analysis;
    const byDate = buildDayItems(priced.shifts, events.filter((event) => event.deleted_at == null), range);
    const summaries = new Map<string, DaySummary>();
    for (const [date, items] of byDate) summaries.set(date, summarizeDay(items, { excluded: excludedIds, conflicting: conflictingIds, currencyOf, workplaceOf }));

    const storedNotes = new Map(stored.map((row) => [row.id, row.note]));
    const patternsById = new Map(patterns.map((row) => [row.id, row]));
    /** The note a stored shift carries, or the one its pattern keeps for that date. */
    const noteOf = (shift: PricedShift): string | null => {
      const { id, recurring_id, shift_date } = shift.shift;
      const note = recurring_id ? notesOf(patternsById.get(recurring_id) ?? { id: recurring_id })[shift_date] : storedNotes.get(id);
      return note?.trim() ? note.trim() : null;
    };

    return {
      days,
      range,
      priced,
      byDate,
      summaries,
      jobsById,
      activeJobs,
      currencyOf,
      noteOf,
      hasAnyShift: stored.length > 0 || patterns.length > 0,
      excluded: excludedIds,
      conflicting: conflictingIds,
      events,
      clock,
    };
  }, [priced, jobs, events, stored, patterns, settings, days, range, clock]);
}

export type ScheduleData = NonNullable<ReturnType<typeof useScheduleData>>;
export type { DayItem };

/** The flags a shift row shows, from the engine's overlap analysis and the job list. */
export function shiftFlags(data: ScheduleData, shift: PricedShift): ShiftRowFlags {
  const id = shift.shift.id;
  return {
    today: shift.shift.shift_date === data.clock.today,
    conflict: data.conflicting.has(id),
    excluded: data.excluded.has(id),
    showJob: data.activeJobs.length > 1,
    job: shift.jobId ? data.jobsById.get(shift.jobId) : undefined,
    currency: data.currencyOf(shift.jobId),
    note: data.noteOf(shift),
  };
}
