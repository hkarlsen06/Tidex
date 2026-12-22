import { type CustomPauseWindows, normalizeCustomPauseWindows, normalizeDateSpecificPauseWindows } from "@payroll";
import { useMemo, useRef } from "react";
import { insertRow } from "@/data/changes";
import { useConflictSheet } from "@/data/ConflictSheet";
import { type RecurringShiftRow, type ShiftRow, useRecurringShifts, useShifts } from "@/data/reads";
import { newId } from "@/data/ids";
import { useViewer } from "@/data/viewer";
import {
  asOneWrite,
  type Change,
  type ClearableColumn,
  type IdTable,
  type NewRow,
  type Rebase,
  type Row,
  type RowChanges,
  type RowVersion,
  useReplaceOccurrence,
  useWrites,
  type WriteResult,
} from "@/data/writes";
import { useFunnel } from "@/features/onboarding/useFunnel";
import type { ShiftCreation } from "@/features/onboarding/funnel";
import { type MessageKey, t } from "@/i18n";
import { toast } from "@/ui";
import {
  copyRows,
  type NewShiftRow,
  planDeletion,
  planOccurrenceEdit,
  type ShiftEdit,
  stopAfterCondition,
  withExclusions,
  withNote,
} from "./occurrences";

type Shown = { id: string; recurring_id?: string | null; shift_date: string; start_time: string; end_time: string };

/**
 * Every shift, pattern and event write the schedule and Add make. Each call returns true when
 * the change is saved. Refusals show a toast; a conflict that survives the automatic rebase
 * opens the conflict sheet, so render `sheets` once in the screen that uses this. A screen that
 * shows its own failure banner (Add) takes the insert errors through `reportInsertError`.
 */
export function useShiftWrites(options: { reportInsertError?: (message: string) => void } = {}) {
  // A ref, so a new callback each render does not rebuild the actions.
  const reportInsertError = useRef(options.reportInsertError);
  reportInsertError.current = options.reportInsertError;
  const shiftWrites = useWrites("user_shifts");
  const recurringWrites = useWrites("recurring_shifts");
  const eventWrites = useWrites("events");
  const shiftConflicts = useConflictSheet<"user_shifts">();
  const recurringConflicts = useConflictSheet<"recurring_shifts">();
  const eventConflicts = useConflictSheet<"events">();
  const replaceOccurrence = useReplaceOccurrence();
  const viewer = useViewer();
  const funnel = useFunnel();
  const shifts = useShifts();
  const patterns = useRecurringShifts();
  // One stored-shift id per occurrence until its conversion saves, so a retry finds the shift it made.
  const replacementIds = useRef(new Map<string, string>());

  const actions = useMemo(() => {
    const writersFor = {
      user_shifts: { writes: shiftWrites, conflicts: shiftConflicts },
      recurring_shifts: { writes: recurringWrites, conflicts: recurringConflicts },
      events: { writes: eventWrites, conflicts: eventConflicts },
    } as const;
    type Table = keyof typeof writersFor & IdTable;

    async function settle<T extends Table>(
      table: T,
      result: WriteResult<T>,
      retry: (revision: number, saved: Row<T>) => Promise<WriteResult<T>>,
    ): Promise<boolean> {
      if (result.status === "ok" || result.status === "exists") return true;
      if (result.status === "error") {
        toast.error(result.message);
        return false;
      }
      const conflicts = writersFor[table].conflicts as unknown as ReturnType<typeof useConflictSheet<T>>;
      const outcome = await conflicts.resolve({ saved: result.row, retry });
      if (outcome.choice === "saved") return false;
      return settle(table, outcome.result, retry);
    }

    async function update<T extends Table>(table: T, current: RowVersion, set: RowChanges<T>, clear?: ClearableColumn<T>[], rebase?: Rebase<T>) {
      const writes = writersFor[table].writes as unknown as ReturnType<typeof useWrites<T>>;
      const result = await writes.update(current, set, clear, rebase);
      return settle(table, result, (revision, saved) => {
        if (!rebase) return writes.update({ id: current.id, revision }, set, clear);
        const change = rebase(saved);
        return writes.update(saved, change.set, change.clear, rebase);
      });
    }

    /** A change to single dates of a pattern, rebuilt from the server's row if another device saved first. */
    function updateDates(row: Row<"recurring_shifts">, change: Rebase<"recurring_shifts">) {
      const first = change(row);
      return update("recurring_shifts", row, first.set, first.clear, change);
    }

    async function remove<T extends Table>(table: T, current: RowVersion) {
      const writes = writersFor[table].writes as unknown as ReturnType<typeof useWrites<T>>;
      const result = await writes.remove(current);
      return settle(table, result, (revision) => writes.remove({ id: current.id, revision }));
    }

    /** `keepId` takes the new id a row gets when its own id names a deleted row (see insertRow). */
    async function insert<T extends Table>(table: T, row: NewRow<T>, keepId?: (id: string) => void) {
      const writes = writersFor[table].writes as unknown as ReturnType<typeof useWrites<T>>;
      const result = await insertRow(row, writes.insert, keepId);
      if (result.status === "error") (reportInsertError.current ?? toast.error)(result.message);
      return result.status === "ok" || result.status === "exists";
    }

    const storedShift = (id: string) => shifts?.find((row) => row.id === id) ?? null;
    const pattern = (id: string) => patterns?.find((row) => row.id === id) ?? null;
    const missing = (message: MessageKey = "common.error.generic") => {
      toast.error(t(message));
      return false;
    };
    /** A write that went through says so, as iOS announces it. */
    const saved = (ok: boolean, message: MessageKey) => {
      if (ok) toast.success(t(message));
      return ok;
    };
    /** A new shift counts toward the onboarding funnel's first shift, as every iOS shift create does. */
    const created = (ok: boolean, method: ShiftCreation = "manual") => {
      if (ok) void funnel.recordShiftCreated(method, viewer.id);
      return ok;
    };

    /** Inserts one shift per row in order; returns the rows that failed, empty when all saved. */
    async function insertShifts(rows: readonly NewShiftRow[]): Promise<NewShiftRow[]> {
      const failed: NewShiftRow[] = [];
      await asOneWrite(async () => {
        for (const row of rows) {
          const result = await shiftWrites.insert(row as NewRow<"user_shifts">);
          if (result.status !== "ok" && result.status !== "exists") failed.push(row);
        }
      });
      created(failed.length < rows.length);
      return failed;
    }

    async function excludeDates(recurringId: string, dates: readonly string[]) {
      const row = pattern(recurringId);
      if (!row) return missing();
      return updateDates(row, (saved) => ({ set: { exclusions: withExclusions(saved, dates) } }));
    }

    return {
      insertShift: async (row: NewShiftRow & { id?: string }, keepId?: (id: string) => void) =>
        created(await insert("user_shifts", row as NewRow<"user_shifts">, keepId)),
      insertShifts,
      updateShift: (row: RowVersion, set: RowChanges<"user_shifts">, clear?: ClearableColumn<"user_shifts">[]) =>
        update("user_shifts", row, set, clear),
      updateRecurring: (
        row: RowVersion,
        set: RowChanges<"recurring_shifts">,
        clear?: ClearableColumn<"recurring_shifts">[],
        rebase?: Rebase<"recurring_shifts">,
      ) => update("recurring_shifts", row, set, clear, rebase),
      insertRecurring: async (row: NewRow<"recurring_shifts">, keepId?: (id: string) => void) =>
        created(await insert("recurring_shifts", row, keepId), "recurring"),
      deletePattern: (row: RecurringShiftRow) => remove("recurring_shifts", row),
      insertEvent: (row: NewRow<"events">, keepId?: (id: string) => void) => insert("events", row, keepId),
      updateEvent: (row: RowVersion, set: RowChanges<"events">, clear?: ClearableColumn<"events">[]) => update("events", row, set, clear),
      removeEvent: (row: RowVersion) => remove("events", row),

      excludeDates,
      stopAfter: (recurringId: string, date: string) => {
        const row = pattern(recurringId);
        return row ? update("recurring_shifts", row, { end_condition: stopAfterCondition(date) }) : missing();
      },

      /** Removes stored shifts and excludes occurrences, one write per pattern. */
      async deleteShifts(selection: readonly Shown[]) {
        const plan = planDeletion(selection);
        let ok = true;
        await asOneWrite(async () => {
          for (const id of plan.remove) {
            const row = storedShift(id);
            ok = (row ? await remove("user_shifts", row) : missing()) && ok;
          }
          for (const [recurringId, dates] of plan.exclude) ok = (await excludeDates(recurringId, dates)) && ok;
        });
        return saved(ok, "shifts.accessibility.shiftsDeleted");
      },

      /** Copies a shown shift to `dates`; returns the dates that failed. */
      async copyShift(source: Shown & { job_id?: string | null; custom_supplements?: ShiftRow["custom_supplements"] }, dates: readonly string[]) {
        const failed = await insertShifts(copyRows(source, dates));
        if (failed.length > 0) toast.error(t("common.error.generic"));
        else toast.success(t("shifts.accessibility.shiftsCopied"));
        return failed.map((row) => row.shift_date);
      },

      async moveShift(shiftId: string, date: string) {
        const row = storedShift(shiftId);
        return row ? saved(await update("user_shifts", row, { shift_date: date }), "shifts.accessibility.shiftsMoved") : missing();
      },

      /** Exact pause windows for a stored shift, or for one occurrence on its pattern. Null removes them. */
      async setPauseWindows(shown: Shown, windows: CustomPauseWindows | null) {
        const normalized = normalizeCustomPauseWindows(windows);
        if (!shown.recurring_id) {
          const row = storedShift(shown.id);
          if (!row) return missing();
          return normalized
            ? update("user_shifts", row, { custom_pause_windows: normalized })
            : update("user_shifts", row, {}, ["custom_pause_windows"]);
        }
        const row = pattern(shown.recurring_id);
        if (!row) return missing();
        return updateDates(row, (saved): Change<"recurring_shifts"> => {
          const byDate = { ...((saved.date_specific_pause_windows as Record<string, CustomPauseWindows> | null | undefined) ?? {}) };
          if (normalized) byDate[shown.shift_date] = normalized;
          else delete byDate[shown.shift_date];
          const all = normalizeDateSpecificPauseWindows(byDate);
          return all ? { set: { date_specific_pause_windows: all } } : { set: {}, clear: ["date_specific_pause_windows"] };
        });
      },

      /**
       * Saves the details editor. `original` is the shift as shown when editing began. A stored
       * shift gets `changes`, the fields edited since; an occurrence becomes a stored shift
       * unless only its note changed (see planOccurrenceEdit).
       */
      async editShift(
        shown: Shown,
        original: { date: string; start: string; end: string },
        edit: ShiftEdit,
        changes?: Change<"user_shifts">,
      ) {
        if (!shown.recurring_id) {
          const row = storedShift(shown.id);
          if (!row) return missing("shifts.save.error.unavailable");
          return changes ? update("user_shifts", row, changes.set, changes.clear) : true;
        }
        const row = pattern(shown.recurring_id);
        if (!row) return missing("shifts.save.error.missingRecurringInfo");
        const plan = planOccurrenceEdit(row, original, edit);
        if (plan.kind === "note") {
          return updateDates(row, (saved) => ({ set: { date_specific_notes: withNote(saved, original.date, plan.note) } }));
        }
        const key = `${row.id}:${original.date}`;
        const id = replacementIds.current.get(key) ?? newId();
        replacementIds.current.set(key, id);
        const result = await replaceOccurrence(row.id, original.date, { ...(plan.insert as NewRow<"user_shifts">), id }, {
          noteFromPattern: plan.noteFromPattern,
          fromPattern: plan.fromPattern,
        });
        if (result.status === "error") {
          toast.error(result.message);
          return false;
        }
        replacementIds.current.delete(key);
        return created(true);
      },
    };
  }, [shiftWrites, recurringWrites, eventWrites, shiftConflicts, recurringConflicts, eventConflicts, replaceOccurrence, shifts, patterns, funnel, viewer.id]);

  const sheets = (
    <>
      {shiftConflicts.sheet}
      {recurringConflicts.sheet}
      {eventConflicts.sheet}
    </>
  );
  return { ...actions, sheets };
}

export type ShiftWrites = ReturnType<typeof useShiftWrites>;
