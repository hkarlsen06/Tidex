import { newId } from "./ids";
import type { IdTable, NewRow, Rebase, RowVersion, WriteResult } from "./writes";

/**
 * The columns of an edit that differ from the row the person edited, so a retry on the
 * server's newer row reasserts only their own changes and keeps what another device changed.
 * A bare `{ id, revision }` has no columns to compare, so everything is kept.
 */
export function onlyChanges(current: object, set: object, clear: readonly string[] = []) {
  const row = current as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  // A bare version says nothing about the columns, so only a full row can show one is already empty.
  const full = Object.keys(row).some((k) => k !== "id" && k !== "revision");
  return {
    set: Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== undefined && !same(v, row[k]))),
    clear: full ? clear.filter((k) => row[k] != null) : [...clear],
  };
}

/**
 * One update and its automatic retry: `send` writes `changes` against `revision`. A plain change
 * goes against the newer of `current` and `settled`, the revision this tab's last write to the
 * row got back, and is resent unchanged after a conflict. A rebased change goes against the
 * revision it was built from, since a newer row may hold dates it lacks, and is rebuilt from
 * the server's row after a conflict.
 */
export async function updateRow<T extends IdTable>(
  current: RowVersion,
  settled: number | undefined,
  set: object,
  clear: readonly string[] | undefined,
  rebase: Rebase<T> | undefined,
  send: (revision: number, changes: ReturnType<typeof onlyChanges>) => Promise<WriteResult<T>>,
): Promise<WriteResult<T>> {
  const revision = rebase ? current.revision : Math.max(current.revision, settled ?? -Infinity);
  const first = await send(revision, onlyChanges(current, set, clear));
  if (first.status !== "conflict" || first.row === null || first.row.deleted_at != null) return first;
  const server = first.row;
  if (!rebase) return await send(server.revision as number, onlyChanges(current, set, clear));
  const rebuilt = rebase(server);
  const changes = onlyChanges(server, rebuilt.set as object, rebuilt.clear);
  // The server row already holds the change, from another device.
  if (Object.keys(changes.set).length === 0 && changes.clear.length === 0) return { status: "ok", row: server };
  return await send(server.revision as number, changes);
}

/**
 * One insert that may resend the id an earlier try gave the row, as Add does after a reload or
 * a failure, so a row that saved is not saved twice. The server answers "exists" for a deleted
 * row too; then the person is adding it again, so it goes in under a new id. `keepId` gets that
 * id before it is sent, for the caller to store in place of the old one.
 */
export async function insertRow<T extends IdTable>(
  row: NewRow<T>,
  send: (row: NewRow<T>) => Promise<WriteResult<T>>,
  keepId?: (id: string) => void,
): Promise<WriteResult<T>> {
  const first = await send(row);
  if (first.status !== "exists" || first.row.deleted_at == null) return first;
  const id = newId();
  keepId?.(id);
  return await send({ ...row, id });
}
