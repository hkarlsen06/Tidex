import { describe, expect, test } from "bun:test";
import type { WageSnapshotRow } from "@/data/reads";
import { planWrites } from "../model/planner";
import { settingsFromRow, snapshotOn } from "../model/settings";
import { type ApplyChangeReply, type PlannedChange, sendPlannedChange } from "./payChange";

const row = (id: string, o: Partial<WageSnapshotRow> = {}) =>
  ({ id, job_id: "job", revision: 1, hourly_wage: 200, supplements: { rules: [] }, overtime: {}, tax_enabled: true, tax_percentage: 20, ...o }) as WageSnapshotRow;

/** wageSnapshots:applyChange over one job's rows: refuses a plan made over other rows than its own. */
function server(rows: WageSnapshotRow[]) {
  const sent: PlannedChange[] = [];
  const send = async (change: PlannedChange): Promise<ApplyChangeReply> => {
    sent.push(change);
    const same = change.planned_over.length === rows.length && rows.every((r) => change.planned_over.some((p) => p.id === r.id && p.revision === r.revision));
    if (!same) return { status: "conflict", snapshots: rows.map((r) => ({ ...r, user_id: "user", created_at: "", updated_at: "" })) } as ApplyChangeReply;
    for (const write of change.snapshots) {
      if (write.kind === "insert") rows.push(row(write.row.id as string, write.row as Partial<WageSnapshotRow>));
      else rows = rows.map((r) => (r.id === write.id ? { ...r, ...write.set, revision: r.revision + 1 } : r));
    }
    return { status: "ok" };
  };
  return { send, sent, wageOn: (date: string) => snapshotOn(date, rows)!.hourly_wage };
}

/** A raise to 250 from January, planned over whatever rows it is given. */
const raise = (rows: WageSnapshotRow[]) =>
  planWrites({ kind: "startingOn", date: "2027-01-01" }, { ...settingsFromRow(snapshotOn("2027-01-01", rows)!), fromDate: "2027-01-01", hourlyWage: 250 }, rows);

describe("sendPlannedChange", () => {
  test("a raise planned before another device added a February entry carries to February", async () => {
    const baseline = row("baseline");
    // The web planned over the baseline alone; another device has since added a tax-only February entry.
    const february = row("february", { from_date: "2027-02-01", tax_percentage: 30 });
    const job = server([baseline, february]);

    expect(await sendPlannedChange("job", [baseline], raise, false, job.send)).toBe(true);
    expect(job.sent).toHaveLength(2);
    expect([job.wageOn("2026-12-15"), job.wageOn("2027-01-15"), job.wageOn("2027-02-15")]).toEqual([200, 250, 250]);
  });

  test("a second conflict saves nothing and reports it", async () => {
    const baseline = row("baseline");
    let sends = 0;
    const busy = async () => {
      sends++;
      return { status: "conflict", snapshots: [{ ...baseline, revision: 1 + sends }] } as unknown as ApplyChangeReply;
    };
    expect(await sendPlannedChange("job", [baseline], raise, false, busy)).toBe(false);
    expect(sends).toBe(2);
  });
});
