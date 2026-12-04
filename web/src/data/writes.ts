import { api } from "@convex/_generated/api";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useMutation } from "convex/react";
import { useMemo } from "react";
import { errorCode, errorMessage } from "./errors";
import { newId } from "./ids";
import { useViewer } from "./viewer";

/** The pay-rule version this bundle understands. Rows with newer rules are rejected with payroll_update_required. */
export const PAYROLL_REVISION = "2026-11";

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

/**
 * Insert, update and remove for one of the six id-keyed tables. Every call sends the
 * viewer as expected_user_id and the payroll revision, and returns a result instead of
 * throwing, so callers handle conflicts and refusals in one place.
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
        return (await call()) as WriteResult<T>;
      } catch (error) {
        if (import.meta.env.DEV) console.error(`write ${table} failed`, error);
        return { status: "error", code: errorCode(error), message: errorMessage(error) };
      }
    };
    return {
      insert: (row: NewRow<T>) =>
        run(() =>
          insertMutation({
            row: withoutUndefined({ ...row, id: row.id ?? newId() }),
            expected_user_id: viewer.id,
            payroll_revision: PAYROLL_REVISION,
          }),
        ),
      update: (current: RowVersion, set: RowChanges<T>, clear?: ClearableColumn<T>[]) =>
        run(() =>
          updateMutation({
            id: current.id,
            expected_revision: current.revision,
            expected_user_id: viewer.id,
            set: withoutUndefined(set as object),
            ...(clear?.length ? { clear } : {}),
            payroll_revision: PAYROLL_REVISION,
          }),
        ),
      remove: (current: RowVersion) =>
        run(() =>
          removeMutation({
            id: current.id,
            expected_revision: current.revision,
            expected_user_id: viewer.id,
            payroll_revision: PAYROLL_REVISION,
          }),
        ),
    };
  }, [table, viewer.id, insertMutation, updateMutation, removeMutation]);
}
