import { api } from "@convex/_generated/api";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useMutation } from "convex/react";
import { useCallback, useMemo } from "react";
import { PAYROLL_REVISION } from "@payroll/revision";
import { errorCode, errorMessage } from "./errors";
import { updateRow } from "./changes";
import { newId } from "./ids";
import { useViewer } from "./viewer";

/** The pay-rule version this bundle understands; the shared engine and the backend change it together. */
export { PAYROLL_REVISION };

const MODULES = {
  jobs: api.jobs,
  user_shifts: api.userShifts,
  events: api.events,
  recurring_shifts: api.recurringShifts,
  wage_snapshots: api.wageSnapshots,
  payroll_adjustments: api.payrollAdjustments,
} as const;

export type IdTable = keyof typeof MODULES;
type Module<T extends IdTable> = (typeof MODULES)[T];

/** A row as the server returns it, with revision, user_id and timestamps. */
export type Row<T extends IdTable> = FunctionReturnType<Module<T>["insert"]>["row"];
/** Columns the client sends on insert. `id` is optional here: the helper makes one. */
export type NewRow<T extends IdTable> = Omit<FunctionArgs<Module<T>["insert"]>["row"], "id"> & { id?: string };
export type RowChanges<T extends IdTable> = FunctionArgs<Module<T>["update"]>["set"];
export type ClearableColumn<T extends IdTable> = NonNullable<FunctionArgs<Module<T>["update"]>["clear"]>[number];

export type WriteResult<T extends IdTable> =
  | { status: "ok"; row: Row<T> }
  /** Insert only: a row with this id already exists. `row` is the server's. */
  | { status: "exists"; row: Row<T> }
  /** Update/remove only: the row changed or was deleted since `revision`. `row` is the server's, null when gone. */
  | { status: "conflict"; row: Row<T> | null }
  /** The server refused the write. `message` is already localized. */
  | { status: "error"; code: string | null; message: string };

/** The id and revision the client last saw; update and remove compare-and-set on it. */
export type RowVersion = { id: string; revision: number };

export type Change<T extends IdTable> = { set: RowChanges<T>; clear?: ClearableColumn<T>[] };
/**
 * Builds a change from a row. Edits to one date in a list or map column (exclusions, date
 * notes, date pause windows) pass one, so a conflict rebuilds the change from the server's
 * row instead of resending a list that would undo another device's dates.
 */
export type Rebase<T extends IdTable> = (row: Row<T>) => Change<T>;

const withoutUndefined = <O extends object>(obj: O): O =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as O;

type AnyMutation = FunctionReference<"mutation">;

// Writes to one row run one at a time, and each sends the revision the previous write got
// back, so two quick edits to a row never conflict with each other.
const rowQueues = new Map<string, Promise<unknown>>();
const settledRevisions = new Map<string, number>();

// How many writes are queued or running, for the shell's Syncing pill.
let activeWrites = 0;
const writeListeners = new Set<() => void>();
export const writeActivity = {
  get: () => activeWrites,
  subscribe(listener: () => void) {
    writeListeners.add(listener);
    return () => writeListeners.delete(listener);
  },
};
const writeCount = (change: number) => {
  activeWrites += change;
  for (const listener of writeListeners) listener();
};

/**
 * Runs writes made one after another as one write, so nothing that waits for them to finish
 * (the Syncing pill, the celebration check) takes the gap between two of them for the end.
 */
export async function asOneWrite<R>(run: () => Promise<R>): Promise<R> {
  writeCount(1);
  try {
    return await run();
  } finally {
    writeCount(-1);
  }
}

export function enqueue<R>(id: string, task: () => Promise<R>): Promise<R> {
  writeCount(1);
  const result = (rowQueues.get(id) ?? Promise.resolve()).then(task, task);
  void result.then(
    () => writeCount(-1),
    () => writeCount(-1),
  );
  const tail = result.catch(() => {});
  rowQueues.set(id, tail);
  void tail.then(() => {
    if (rowQueues.get(id) === tail) rowQueues.delete(id);
  });
  return result;
}

/** Resolves once every write queued so far has finished, whatever its outcome. */
export const pendingWrites = async () => {
  await Promise.all([...rowQueues.values()]);
};

/** The newer of the caller's revision and the one this tab's last write to the row returned. */
const expectedRevision = (current: RowVersion) => Math.max(current.revision, settledRevisions.get(current.id) ?? -Infinity);

function settle<T extends IdTable>(result: WriteResult<T>): WriteResult<T> {
  if ((result.status === "ok" || result.status === "exists") && result.row) {
    settledRevisions.set(result.row.id as string, result.row.revision as number);
  }
  return result;
}

/**
 * Insert, update and remove for one of the six id-keyed tables. Every call sends the
 * viewer as expected_user_id and the payroll revision, and returns a result instead of
 * throwing, so callers handle conflicts and refusals in one place. A conflict is retried
 * once on the server's revision with the same change, as the iOS sync does, before the
 * caller sees it. Only the columns of `set` that differ from `current` are sent. Take `set`
 * against the row as it was when the person started editing, so neither the first write nor
 * the retry overwrites a field they didn't touch. When the person did change a field another
 * device changed too, their value wins and a delete of a changed row goes through, as on iOS.
 * An edit of single dates in a list or map column passes `rebase` (see Rebase).
 */
export function useWrites<T extends IdTable>(table: T) {
  const viewer = useViewer();
  const mod = MODULES[table] as unknown as Record<"insert" | "update" | "remove", AnyMutation>;
  const insertMutation = useMutation(mod.insert);
  const updateMutation = useMutation(mod.update);
  const removeMutation = useMutation(mod.remove);

  return useMemo(() => {
    const run = async (call: () => Promise<unknown>): Promise<WriteResult<T>> => {
      try {
        return settle((await call()) as WriteResult<T>);
      } catch (error) {
        if (import.meta.env.DEV) console.error(`write ${table} failed`, error);
        return { status: "error", code: errorCode(error), message: errorMessage(error) };
      }
    };
    const update = (current: RowVersion, set: RowChanges<T>, clear?: ClearableColumn<T>[], rebase?: Rebase<T>) =>
      enqueue(current.id, async () =>
        settle(
          await updateRow(current, settledRevisions.get(current.id), set as object, clear, rebase, (revision, changes) =>
            run(() =>
              updateMutation({
                id: current.id,
                expected_revision: revision,
                expected_user_id: viewer.id,
                set: changes.set,
                ...(changes.clear.length ? { clear: changes.clear as ClearableColumn<T>[] } : {}),
                payroll_revision: PAYROLL_REVISION,
              }),
            ),
          ),
        ),
      );
    const remove = (current: RowVersion) =>
      enqueue(current.id, async () => {
        const attempt = (revision: number) =>
          run(() =>
            removeMutation({
              id: current.id,
              expected_revision: revision,
              expected_user_id: viewer.id,
              payroll_revision: PAYROLL_REVISION,
            }),
          );
        const first = await attempt(expectedRevision(current));
        if (first.status !== "conflict" || first.row === null || first.row.deleted_at != null) return first;
        return await attempt(first.row.revision as number);
      });
    const insert = (row: NewRow<T>) => {
      const id = row.id ?? newId();
      return enqueue(id, () =>
        run(() =>
          insertMutation({
            row: withoutUndefined({ ...row, id }),
            expected_user_id: viewer.id,
            payroll_revision: PAYROLL_REVISION,
          }),
        ),
      );
    };
    return { insert, update, remove };
  }, [table, viewer.id, insertMutation, updateMutation, removeMutation]);
}

/** Columns a converted occurrence can take from its pattern as the server has it. Breaks and supplements are those set for its date alone. */
export type PatternColumn = "job_id" | "start_time" | "end_time" | "custom_pause_windows" | "custom_supplements";

/**
 * Saves an edited recurring occurrence as a stored shift and excludes its date from the
 * pattern in one server transaction. Send the same row id on a retry: the server then
 * answers "exists" and changes nothing. An occurrence another device changed or deleted first
 * comes back as an error with code "occurrence_gone". `noteFromPattern` gives the shift the
 * date's note as the server has it, for an edit that left the note alone, and `fromPattern`
 * does the same for the columns it names. `endNow` says the row's end is now, and the
 * server refuses with "occurrence_gone" when the pattern no longer has the occurrence running then.
 */
export function useReplaceOccurrence() {
  const viewer = useViewer();
  const mutation = useMutation(api.userShifts.replaceOccurrence);
  return useCallback(
    (
      recurringId: string,
      date: string,
      row: NewRow<"user_shifts"> & { id: string },
      options: { noteFromPattern?: boolean; fromPattern?: PatternColumn[]; endNow?: boolean } = {},
    ) =>
      enqueue(recurringId, async (): Promise<WriteResult<"user_shifts">> => {
        try {
          const result = await mutation({
            expected_user_id: viewer.id,
            payroll_revision: PAYROLL_REVISION,
            recurring_id: recurringId,
            date,
            row: withoutUndefined(row),
            ...(options.noteFromPattern ? { note_from_pattern: true } : {}),
            ...(options.fromPattern?.length ? { from_pattern: options.fromPattern } : {}),
            ...(options.endNow ? { end_now: true } : {}),
          });
          return settle(result as WriteResult<"user_shifts">);
        } catch (error) {
          if (import.meta.env.DEV) console.error("replace occurrence failed", error);
          return { status: "error", code: errorCode(error), message: errorMessage(error) };
        }
      }),
    [viewer.id, mutation],
  );
}
