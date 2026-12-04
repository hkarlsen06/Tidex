import { api } from "@convex/_generated/api";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useMutation } from "convex/react";
import { useMemo } from "react";
import { PAYROLL_REVISION } from "@payroll/revision";
import { errorCode, errorMessage } from "./errors";
import { onlyChanges } from "./changes";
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
 * caller sees it. Pass the row you edited as `current` and only the columns that differ
 * from it are sent, so the retry never overwrites a field the person didn't touch. When
 * the person did change a field another device changed too, their value wins and a delete
 * of a changed row goes through, as on iOS.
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
    /** Runs `attempt` against the expected revision, and once more against the server's after a conflict. */
    const withRebase = (current: RowVersion, attempt: (revision: number) => Promise<WriteResult<T>>) =>
      enqueue(current.id, async () => {
        const first = await attempt(expectedRevision(current));
        if (first.status !== "conflict" || first.row === null || first.row.deleted_at != null) return first;
        return await attempt(first.row.revision as number);
      });
    const update = (current: RowVersion, set: RowChanges<T>, clear?: ClearableColumn<T>[]) => {
      const changes = onlyChanges(current, set as object, clear);
      return withRebase(current, (revision) =>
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
      );
    };
    const remove = (current: RowVersion) =>
      withRebase(current, (revision) =>
        run(() =>
          removeMutation({
            id: current.id,
            expected_revision: revision,
            expected_user_id: viewer.id,
            payroll_revision: PAYROLL_REVISION,
          }),
        ),
      );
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
