import { ConvexError, v, type Validator, type VString } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import schema from "../schema";
import { requireViewer } from "./auth";
import { checkColumns } from "./columns";
import { entryFromBuild, readsDatedRules, rowForBuild, writeFromBuild } from "./olderBuilds";
import { requireCompatibleJob } from "./payrollCompatibility";
import { nextRevision } from "./revision";

// Writes for the synced tables keyed by `id`. They keep the contract the app's sync
// coordinator has with Postgres:
// - insert takes a row with an id made on the device. If that id exists, it returns
//   the server row with status "exists", which replaces the 23505 refetch.
// - insert, update and remove take expected_user_id, the account that queued the write,
//   and throw "wrong_user" when the viewer is someone else. A sync in flight across an
//   account switch or the end of an impersonation then can't put one account's rows in
//   another's, and can't read the other account's "conflict" reply as its own.
// - update and remove are compare-and-set on `revision` and skip deleted rows. A miss
//   returns status "conflict" with the server row (null if it is gone), which replaces
//   the zero-row result and the refetch by id.
// - Broken constraints throw ConvexError({ code }), which replaces the 22/23/P0 errors.
// The server sets user_id, created_at, updated_at, revision and deleted_at.

export type IdTable =
  | "jobs"
  | "user_shifts"
  | "events"
  | "recurring_shifts"
  | "wage_snapshots"
  | "payroll_adjustments";

type SyncedDoc<T extends IdTable> = { [K in IdTable]: Doc<K> }[T];
type SyncedRow<T extends IdTable> = { [K in IdTable]: Omit<Doc<K>, "_id" | "_creationTime"> }[T];

export type Hooks<T extends IdTable> = {
  /** Values for columns with a Postgres default, used when the insert leaves them out. */
  defaults?: (ctx: MutationCtx, userId: string) => Promise<Partial<SyncedRow<T>>>;
  /**
   * Fields to rewrite before check, so a value stays canonical against another. undefined clears.
   * `changed` holds the keys the write sets or clears, every provided key on insert. `prev` is
   * null on insert.
   */
  canonicalize?: (row: SyncedRow<T>, prev: SyncedDoc<T> | null, changed: ReadonlySet<string>) => Partial<SyncedRow<T>>;
  /** Throws via reject() when the row breaks a rule. `prev` is null on insert. */
  check?: (
    ctx: MutationCtx,
    row: SyncedRow<T>,
    prev: SyncedDoc<T> | null,
    changed: ReadonlySet<string>,
  ) => Promise<void>;
  /** Runs after an insert only, after afterWrite. */
  afterInsert?: (ctx: MutationCtx, row: SyncedDoc<T>) => Promise<void>;
  /** Runs after an insert or update. Every other row it changes needs nextRevision(). */
  afterWrite?: (ctx: MutationCtx, row: SyncedDoc<T>, changed: ReadonlySet<string>) => Promise<void>;
  beforeRemove?: (ctx: MutationCtx, row: SyncedDoc<T>) => Promise<void>;
  afterRemove?: (ctx: MutationCtx, row: SyncedDoc<T>) => Promise<void>;
  /** Extra fields a remove sets, such as is_default: false on jobs. */
  removePatch?: Partial<SyncedRow<T>>;
};

/** The rows that aren't deleted. */
export const live = <T extends { deleted_at?: string }>(rows: T[]) => rows.filter((r) => r.deleted_at === undefined);

export function reject(code: string, message?: string): never {
  throw new ConvexError(message === undefined ? { code } : { code, message });
}

/** Throws "wrong_user" when the app queued the write for another account than the viewer. */
export function requireExpectedUser(userId: string, expectedUserId: string) {
  if (expectedUserId !== userId) reject("wrong_user", "The row was queued for another account");
}

/** Character count as Postgres char_length() counts it. */
export const chars = (s: string) => [...s].length;

export function publicRow<D extends { _id: unknown; _creationTime: number }>(doc: D) {
  const { _id, _creationTime, ...row } = doc;
  return row;
}

const serverFields = ["user_id", "revision", "created_at", "updated_at", "deleted_at"] as const;

function rewrite(row: Record<string, unknown>, fixes: Record<string, unknown> | undefined) {
  for (const [k, value] of Object.entries(fixes ?? {})) {
    if (value === undefined) delete row[k];
    else row[k] = value;
  }
}

export function syncedTable<T extends IdTable>(
  table: T,
  hooks: Hooks<T> = {},
  defaultable: string[] = [],
) {
  const fields: Record<string, Validator<unknown, "required" | "optional">> & { id: VString<string> } =
    schema.tables[table].validator.fields;
  const all = v.object(fields).omit(...serverFields);
  const insertRow = defaultable.length
    ? all
        .omit(...defaultable)
        .extend(Object.fromEntries(defaultable.map((k) => [k, v.optional(all.fields[k])])))
    : all;
  const optionalFields = Object.keys(all.fields).filter(
    (k) => all.fields[k].isOptional === "optional",
  );
  // JSON can't carry undefined, so updates list the fields to clear.
  const clearable = v.array(v.union(...optionalFields.map((k) => v.literal(k))));
  const updateArgs = {
    id: v.string(),
    expected_revision: v.number(),
    set: all.omit("id").partial(),
    clear: v.optional(clearable),
  };

  // The fixed table name keeps each query tied to T; Convex resolves shared indexes on the union.
  const byUuid = async (ctx: MutationCtx, id: string) =>
    await ctx.db.query(table as IdTable).withIndex("by_uuid", (q) => q.eq("id", id)).unique() as SyncedDoc<T> | null;

  // The writes take the user they act for. The app's mutations below pass the viewer, and
  // the MCP server passes the user its OAuth token names. A caller that writes many rows can
  // pass its own afterInsert or afterRemove to collect them and run the hook's work once.
  const insertFor = async (
    ctx: MutationCtx,
    userId: string,
    { row: sent, payroll_revision }: { row: Record<string, unknown> & { id: string }; payroll_revision?: string },
    afterInsert = hooks.afterInsert,
  ) => {
    const existing = await byUuid(ctx, sent.id);
    if (existing !== null) {
      if (existing.user_id !== userId) reject("id_taken");
      await requireCompatibleJob(ctx, userId, table, existing, payroll_revision);
      return { status: "exists" as const, row: publicRow(rowForBuild(payroll_revision, existing)) };
    }
    let row: Record<string, unknown> = sent;
    if (table === "wage_snapshots" && !readsDatedRules(payroll_revision)) {
      const jobEntries = await ctx.db
        .query("wage_snapshots")
        .withIndex("by_user_job_from_date", (q) => q.eq("user_id", userId).eq("job_id", sent.job_id as string))
        .collect();
      row = entryFromBuild(payroll_revision, sent, jobEntries);
    }
    await requireCompatibleJob(ctx, userId, table, row, payroll_revision);
    checkColumns(table, row);
    const now = new Date().toISOString();
    const revision = await nextRevision(ctx);
    const doc = {
      ...(await hooks.defaults?.(ctx, userId)),
      ...row,
      user_id: userId,
      created_at: now,
      updated_at: now,
      revision,
    } as SyncedRow<T>;
    const changed = new Set(Object.keys(row));
    rewrite(doc, hooks.canonicalize?.(doc, null, changed));
    await hooks.check?.(ctx, doc, null, changed);
    const saved = (await ctx.db.get(await ctx.db.insert(table as IdTable, doc)))! as SyncedDoc<T>;
    await hooks.afterWrite?.(ctx, saved, changed);
    await afterInsert?.(ctx, saved);
    return { status: "ok" as const, row: publicRow(rowForBuild(payroll_revision, saved)) };
  };

  const updateFor = async (
    ctx: MutationCtx,
    userId: string,
    args: {
      id: string;
      expected_revision: number;
      set: Record<string, unknown>;
      clear?: string[];
      payroll_revision?: string;
    },
  ) => {
    const prev = await byUuid(ctx, args.id);
    if (prev === null || prev.user_id !== userId) return { status: "conflict" as const, row: null };
    await requireCompatibleJob(ctx, userId, table, prev, args.payroll_revision);
    if (prev.deleted_at !== undefined || prev.revision !== args.expected_revision) {
      return { status: "conflict" as const, row: publicRow(rowForBuild(args.payroll_revision, prev)) };
    }
    const set = writeFromBuild(args.payroll_revision, prev, args.set, args.clear);
    await requireCompatibleJob(ctx, userId, table, { ...prev, ...set }, args.payroll_revision);
    checkColumns(table, set);
    const cleared = Object.fromEntries((args.clear ?? []).map((k) => [k, undefined]));
    const revision = await nextRevision(ctx);
    const patch = { ...set, ...cleared, updated_at: new Date().toISOString(), revision };
    const changed = new Set([...Object.keys(set), ...Object.keys(cleared)]);
    const next = { ...prev, ...patch };
    for (const k of Object.keys(cleared)) delete next[k];
    const fixes = hooks.canonicalize?.(next, prev, changed);
    Object.assign(patch, fixes);
    rewrite(next, fixes);
    await hooks.check?.(ctx, next, prev, changed);
    await ctx.db.patch(prev._id as Id<IdTable>, patch);
    const saved = (await ctx.db.get(prev._id))! as SyncedDoc<T>;
    await hooks.afterWrite?.(ctx, saved, changed);
    return { status: "ok" as const, row: publicRow(rowForBuild(args.payroll_revision, saved)) };
  };

  /** Soft delete. The purge job removes the row later. */
  const removeFor = async (
    ctx: MutationCtx,
    userId: string,
    args: { id: string; expected_revision: number; payroll_revision?: string },
    afterRemove = hooks.afterRemove,
  ) => {
    const prev = await byUuid(ctx, args.id);
    if (prev === null || prev.user_id !== userId) return { status: "conflict" as const, row: null };
    await requireCompatibleJob(ctx, userId, table, prev, args.payroll_revision);
    if (prev.deleted_at !== undefined || prev.revision !== args.expected_revision) {
      return { status: "conflict" as const, row: publicRow(rowForBuild(args.payroll_revision, prev)) };
    }
    await hooks.beforeRemove?.(ctx, prev);
    const now = new Date().toISOString();
    const revision = await nextRevision(ctx);
    await ctx.db.patch(prev._id as Id<IdTable>, { ...hooks.removePatch, deleted_at: now, updated_at: now, revision });
    const saved = (await ctx.db.get(prev._id))! as SyncedDoc<T>;
    await afterRemove?.(ctx, saved);
    return { status: "ok" as const, row: publicRow(rowForBuild(args.payroll_revision, saved)) };
  };

  const insert = mutation({
    args: { row: insertRow, expected_user_id: v.string(), payroll_revision: v.optional(v.string()) },
    handler: async (
      ctx,
      { row, expected_user_id, payroll_revision }: { row: Record<string, unknown> & { id: string }; expected_user_id: string; payroll_revision?: string },
    ) => {
      const { user } = await requireViewer(ctx);
      requireExpectedUser(user.id, expected_user_id);
      return await insertFor(ctx, user.id, { row, payroll_revision });
    },
  });

  const update = mutation({
    args: { ...updateArgs, expected_user_id: v.string(), payroll_revision: v.optional(v.string()) },
    handler: async (ctx, { expected_user_id, ...args }) => {
      const { user } = await requireViewer(ctx);
      requireExpectedUser(user.id, expected_user_id);
      return await updateFor(ctx, user.id, args as Parameters<typeof updateFor>[2]);
    },
  });

  const remove = mutation({
    args: { id: v.string(), expected_revision: v.number(), expected_user_id: v.string(), payroll_revision: v.optional(v.string()) },
    handler: async (ctx, { expected_user_id, ...args }) => {
      const { user } = await requireViewer(ctx);
      requireExpectedUser(user.id, expected_user_id);
      return await removeFor(ctx, user.id, args);
    },
  });

  return { insert, update, remove, insertFor, updateFor, removeFor, insertRow, updateArgs };
}

/** The job a shift, recurring shift or wage snapshot points to. A payroll adjustment may point to an archived one (payrollAdjustments.ts). */
export async function requireLiveJob(ctx: MutationCtx, userId: string, jobId: string) {
  const job = await ctx.db
    .query("jobs")
    .withIndex("by_uuid", (q) => q.eq("id", jobId))
    .unique();
  if (
    job === null ||
    job.user_id !== userId ||
    job.deleted_at !== undefined ||
    job.archived_at !== undefined
  ) {
    reject("job_not_available", "job_id must belong to same user");
  }
  return job;
}
