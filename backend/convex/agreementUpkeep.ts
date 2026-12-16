import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { upkeepAgreement, upkeepEntry, type Upkeep, type UpkeepAgreement } from "./lib/agreementUpkeep";
import { PAYROLL_REVISION } from "./lib/payrollCompatibility";
import { tariffCatalogue } from "./lib/tariffCatalogue";
import { wageSnapshotWrites } from "./wageSnapshots";

// Applies catalogue corrections to the agreement rules saved pay entries copied, with no
// confirmation, as docs/payroll-history.md asks. A daily cron runs it, and an operator can
// run `preview` first to see what would change. Each write bumps the row's revision, so
// every device pulls the corrected entry.

const PAGE = 100;

async function agreements(ctx: QueryCtx): Promise<Map<string, UpkeepAgreement>> {
  const legacy = await ctx.db.query("tariff_versions").collect();
  return new Map(
    tariffCatalogue.map((entry) => [
      entry.type.id,
      upkeepAgreement(entry.version, legacy.filter((row) => row.tariff_type_id === entry.type.id)),
    ]),
  );
}

function plan(snapshot: Doc<"wage_snapshots">, known: Map<string, UpkeepAgreement>): Upkeep | undefined {
  if (snapshot.deleted_at !== undefined || snapshot.tariff_type_id === undefined) return undefined;
  const agreement = known.get(snapshot.tariff_type_id);
  if (agreement === undefined) return undefined;
  return upkeepEntry({ overtime: snapshot.overtime, supplements: snapshot.supplements }, agreement);
}

const changes = (upkeep: Upkeep | undefined): upkeep is Upkeep => upkeep !== undefined && Object.keys(upkeep.set).length > 0;

/** Corrects one page of agreement entries and schedules the next page. Running it again changes nothing. */
export const run = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("wage_snapshots").paginate({ cursor: cursor ?? null, numItems: PAGE });
    const known = await agreements(ctx);
    let corrected = 0;
    const skipped: string[] = [];
    for (const snapshot of page.page) {
      const upkeep = plan(snapshot, known);
      if (!changes(upkeep)) continue;
      // A row the write checks refuse, such as an old duplicate date, keeps its rules and doesn't stop the run.
      // The checks throw before the row is written.
      try {
        const result = await wageSnapshotWrites.update(ctx, snapshot.user_id, {
          id: snapshot.id,
          expected_revision: snapshot.revision,
          set: upkeep.set,
          payroll_revision: PAYROLL_REVISION,
        });
        if (result.status === "ok") corrected++;
      } catch (error) {
        skipped.push(snapshot.id);
        console.warn(`agreement upkeep skipped wage snapshot ${snapshot.id}: ${String(error)}`);
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.agreementUpkeep.run, { cursor: page.continueCursor });
    return { corrected, skipped, done: page.isDone };
  },
});

/** What `run` would change on one page, without writing. Pass `cursor` back until `done`. */
export const preview = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("wage_snapshots").paginate({ cursor, numItems: PAGE });
    const known = await agreements(ctx);
    const counts: Record<string, Record<string, number>> = {};
    const writes: { id: string; tariff_type_id: string; set: Upkeep["set"] }[] = [];
    for (const snapshot of page.page) {
      const upkeep = plan(snapshot, known);
      if (upkeep === undefined) continue;
      const bucket = (counts[snapshot.tariff_type_id!] ??= {});
      for (const key of [`overtime_${upkeep.overtime}`, `supplements_${upkeep.supplements}`]) bucket[key] = (bucket[key] ?? 0) + 1;
      if (changes(upkeep)) writes.push({ id: snapshot.id, tariff_type_id: snapshot.tariff_type_id!, set: upkeep.set });
    }
    return { counts, writes, cursor: page.continueCursor, done: page.isDone };
  },
});
