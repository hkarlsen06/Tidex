import { describe, expect, test } from "bun:test";
import { insertRow, onlyChanges, removeRow, updateRow } from "./changes";

const shift = { id: "s1", revision: 4, note: "Opening", start_time: "08:00", end_time: "16:00", custom_pause_windows: [{ a: 1 }] };

test("an edit of the note leaves the times the iPhone may have changed out of the write", () => {
  const edited = { ...shift, note: "Closing" };
  expect(onlyChanges(shift, edited)).toEqual({ set: { note: "Closing" }, clear: [] });
});

test("unchanged structured columns are not resent, changed ones are", () => {
  expect(onlyChanges(shift, { custom_pause_windows: [{ a: 1 }], end_time: "17:00" }).set).toEqual({ end_time: "17:00" });
});

test("only columns the row has are cleared", () => {
  expect(onlyChanges(shift, {}, ["note", "custom_supplements"]).clear).toEqual(["note"]);
});

test("a bare id and revision keeps the whole change, clears included", () => {
  expect(onlyChanges({ id: "s1", revision: 4 }, { note: "x", end_time: undefined })).toEqual({ set: { note: "x" }, clear: [] });
  // Restoring an archived job sends only its version and clears archived_at; that clear must reach the server.
  expect(onlyChanges({ id: "j1", revision: 2 }, {}, ["archived_at", "half_tax_month"]).clear).toEqual(["archived_at", "half_tax_month"]);
});

describe("an update that meets another device's write", () => {
  type Pattern = { id: string; revision: number; exclusions: string[]; start_time: string };
  /** A server holding one pattern row, with update's compare-and-set. */
  function server(row: Pattern) {
    const sent: { revision: number; set: Record<string, unknown> }[] = [];
    const send = async (revision: number, changes: { set: Record<string, unknown> }) => {
      sent.push({ revision, set: changes.set });
      if (revision !== row.revision) return { status: "conflict" as const, row: { ...row } as never };
      row = { ...row, ...changes.set, revision: row.revision + 1 };
      return { status: "ok" as const, row: { ...row } as never };
    };
    return { send, sent, row: () => row };
  }
  const exclude = (date: string) => (row: { exclusions?: unknown }) => ({
    set: { exclusions: [...new Set([...((row.exclusions as string[]) ?? []), date])].sort() },
  });
  const opened: Pattern = { id: "p", revision: 5, exclusions: [], start_time: "08:00" };

  test("two devices excluding different dates both keep their date", async () => {
    const remote = server({ ...opened, revision: 6, exclusions: ["2026-12-07"] });
    const change = exclude("2026-12-14");
    const result = await updateRow(opened, undefined, change(opened).set, undefined, change as never, remote.send);
    expect(result.status).toBe("ok");
    expect(remote.row().exclusions).toEqual(["2026-12-07", "2026-12-14"]);
  });

  test("a second exclusion built from a row this tab already changed keeps the first", async () => {
    // This tab's first write took the row to revision 6; the live query still shows revision 5.
    const remote = server({ ...opened, revision: 6, exclusions: ["2026-12-07"] });
    const change = exclude("2026-12-14");
    await updateRow(opened, 6, change(opened).set, undefined, change as never, remote.send);
    expect(remote.row().exclusions).toEqual(["2026-12-07", "2026-12-14"]);
  });

  test("a date another device already excluded is not written again", async () => {
    const remote = server({ ...opened, revision: 6, exclusions: ["2026-12-14"] });
    const change = exclude("2026-12-14");
    const result = await updateRow(opened, undefined, change(opened).set, undefined, change as never, remote.send);
    expect(result.status).toBe("ok");
    expect(remote.sent.length).toBe(1);
  });

  test("a plain change is resent as it was, on the server's revision", async () => {
    const remote = server({ ...opened, revision: 6, exclusions: ["2026-12-07"] });
    await updateRow(opened, undefined, { start_time: "09:00" }, undefined, undefined, remote.send);
    expect(remote.sent.map((s) => s.revision)).toEqual([5, 6]);
    expect(remote.row()).toMatchObject({ start_time: "09:00", exclusions: ["2026-12-07"] });
  });
});

describe("an insert that resends an earlier try's id", () => {
  type Stored = { id: string; shift_date: string; deleted_at: string | null };
  /** A server whose insert answers "exists" for any id it holds, deleted or not. */
  function server() {
    const rows = new Map<string, Stored>();
    const send = async (row: { id?: string; shift_date: string }) => {
      const existing = rows.get(row.id!);
      if (existing) return { status: "exists" as const, row: existing as never };
      rows.set(row.id!, { id: row.id!, shift_date: row.shift_date, deleted_at: null });
      return { status: "ok" as const, row: rows.get(row.id!) as never };
    };
    const live = () => [...rows.values()].filter((row) => row.deleted_at === null).map((row) => row.shift_date);
    return { send, rows, live };
  }
  const monday = { id: "x", shift_date: "2026-12-07" };

  test("a row that already saved is not saved twice", async () => {
    const remote = server();
    await insertRow(monday as never, remote.send as never);
    expect((await insertRow(monday as never, remote.send as never)).status).toBe("exists");
    expect(remote.live()).toEqual(["2026-12-07"]);
  });

  test("a row deleted since it saved is added again", async () => {
    const remote = server();
    await insertRow(monday as never, remote.send as never);
    remote.rows.get("x")!.deleted_at = "2026-12-04T08:00:00Z";
    expect((await insertRow(monday as never, remote.send as never)).status).toBe("ok");
    expect(remote.live()).toEqual(["2026-12-07"]);
  });

  test("the new id a deleted row's re-add got is kept, so resending after a reload adds nothing", async () => {
    const remote = server();
    await insertRow(monday as never, remote.send as never);
    remote.rows.get("x")!.deleted_at = "2026-12-04T08:00:00Z";
    // The draft keeps the id each row goes out under; a reload resends what it kept.
    let kept = monday.id;
    const keep = (id: string) => void (kept = id);
    await insertRow(monday as never, remote.send as never, keep);
    expect((await insertRow({ ...monday, id: kept } as never, remote.send as never, keep)).status).toBe("exists");
    expect(remote.live()).toEqual(["2026-12-07"]);
  });
});

describe("a write to a row another device deleted", () => {
  const deleted = { id: "s1", revision: 9, deleted_at: "2026-12-01T10:00:00Z" };
  const send = async () => ({ status: "conflict" as const, row: deleted as never });

  test("an update reads as a row that is gone, so there is nothing to keep mine over", async () => {
    expect(await updateRow(shift, undefined, { note: "x" }, undefined, undefined, send)).toEqual({ status: "conflict", row: null });
  });

  test("a delete seen only on the retry reads as gone too", async () => {
    const replies = [{ ...deleted, deleted_at: undefined }, deleted];
    const result = await updateRow(shift, undefined, { note: "x" }, undefined, undefined, async () => ({ status: "conflict", row: replies.shift() as never }));
    expect(result).toEqual({ status: "conflict", row: null });
  });

  test("removing it has already happened", async () => {
    expect((await removeRow(4, send)).status).toBe("ok");
  });
});
