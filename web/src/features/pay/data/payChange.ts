// One save of the pay editor through `wageSnapshots:applyChange`, planned over the job's snapshots.
import type { api } from "@convex/_generated/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { newId } from "@/data/ids";
import type { WageSnapshotRow } from "@/data/reads";
import type { WageSnapshotWrite } from "../model/planner";
import { snapshotInsertRow, snapshotUpdate } from "../model/settings";

type ApplyChangeArgs = FunctionArgs<typeof api.wageSnapshots.applyChange>;
export type SnapshotWriteArgs = ApplyChangeArgs["snapshots"][number];
export type ApplyChangeReply = FunctionReturnType<typeof api.wageSnapshots.applyChange>;
/** What one attempt sends: the planned writes and the job's snapshots they were planned over. */
export type PlannedChange = Pick<ApplyChangeArgs, "planned_over" | "snapshots">;

const withoutUndefined = <O extends object>(obj: O): O =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as O;

/** The planned writes as `wageSnapshots:applyChange` takes them. */
function snapshotWriteArgs(jobId: string, writes: WageSnapshotWrite[], rows: WageSnapshotRow[]): SnapshotWriteArgs[] {
  return writes.map((write) => {
    if (write.kind === "create") return { kind: "insert", row: withoutUndefined({ ...snapshotInsertRow(jobId, write.settings), id: newId() }) };
    const row = rows.find((r) => r.id === write.id)!;
    const { set, clear } = snapshotUpdate(write.settings);
    return { kind: "update", id: row.id, expected_revision: row.revision as number, set: withoutUndefined(set), ...(clear.length ? { clear } : {}) };
  });
}

/**
 * Plans the change over `rows`, the job's live snapshots, and sends the plan with their revisions.
 * If another device added, changed or removed one of them first, the server saves nothing and
 * returns its rows. The change is then planned over those and sent once more, as row writes retry
 * once. Returns false when that try conflicts too. A change that writes nothing is not sent.
 * `plan` throws WageChangePlanError when the change no longer fits.
 */
export async function sendPlannedChange(
  jobId: string,
  rows: WageSnapshotRow[],
  plan: (rows: WageSnapshotRow[]) => WageSnapshotWrite[],
  changesJob: boolean,
  send: (change: PlannedChange) => Promise<ApplyChangeReply>,
): Promise<boolean> {
  let current = rows;
  for (let attempt = 0; attempt < 2; attempt++) {
    const snapshots = snapshotWriteArgs(jobId, plan(current), current);
    if (snapshots.length === 0 && !changesJob) return true;
    const reply = await send({ planned_over: current.map((r) => ({ id: r.id, revision: r.revision as number })), snapshots });
    if (reply.status === "ok") return true;
    current = reply.snapshots as WageSnapshotRow[];
  }
  return false;
}
