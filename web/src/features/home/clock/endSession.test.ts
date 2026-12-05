import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { WriteResult } from "@/data/writes";
import { handOverSession, saveClockOut, type ShiftWrites } from "./endSession";
import { type ClockSession, clockSessionStore, instantAt } from "./session";

const OSLO = "Europe/Oslo";
const at = (date: string, time: string) => instantAt(date, time, OSLO);

const memory = new Map<string, string>();
const storage = globalThis as { localStorage?: unknown };
storage.localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
};
afterAll(() => delete storage.localStorage);

type Row = { id: string; job_id: string; shift_date: string; start_time: string; end_time: string; revision: number; deleted_at?: string | null };

/** The server's shifts behind insert and update, one write at a time; `hold` keeps writes from landing until `release`. */
function server(rows: Row[] = []) {
  const stored = new Map(rows.map((r) => [r.id, r]));
  let last: Promise<unknown> = Promise.resolve();
  let gate: Promise<void> = Promise.resolve();
  let open = () => {};
  const land = <R,>(apply: () => R): Promise<R> => {
    const done = last.then(() => gate).then(apply);
    last = done;
    return done;
  };
  const result = (status: "ok" | "exists" | "conflict", row: Row) => ({ status, row }) as unknown as WriteResult<"user_shifts">;
  const writes: ShiftWrites = {
    insert: (row) =>
      land(() => {
        const existing = stored.get(row.id!);
        if (existing) return result("exists", existing);
        const saved = { ...(row as Row), revision: 1 };
        stored.set(saved.id, saved);
        return result("ok", saved);
      }),
    update: (current, set) =>
      land(() => {
        const row = stored.get(current.id)!;
        if (row.revision !== current.revision) return result("conflict", row);
        const saved = { ...row, ...(set as Partial<Row>), revision: row.revision + 1 };
        stored.set(saved.id, saved);
        return result("ok", saved);
      }),
  };
  return {
    writes,
    rows: () => [...stored.values()].map((r) => `${r.id} ${r.job_id} ${r.shift_date} ${r.start_time}-${r.end_time}`).sort(),
    hold: () => {
      gate = new Promise((resolve) => (open = resolve));
    },
    release: () => open(),
  };
}

const session: ClockSession = { id: "s1", userId: "u1", jobId: "j1", startedAt: at("2026-03-10", "20:00"), createdAt: at("2026-03-10", "20:00") };
/** Save in Clock Out Review, opened on `session`. */
const review = (end: string) => ({ sessionId: session.id, start: session.startedAt, end: at("2026-03-10", end), jobId: "j1" });

beforeEach(() => {
  memory.clear();
  clockSessionStore.save(session);
});

describe("ending a clock session", () => {
  test("a clock-out saved while a hand-over is saving stores nothing over it and reports the session ended", async () => {
    // A 22:00-24:00 shift on another job starts while Clock Out Review is open.
    const ongoing = { id: "b", revision: 1, job_id: "j2", shift_date: "2026-03-10", start_time: "22:00", end_time: "24:00" };
    const backend = server([{ ...ongoing }]);
    backend.hold();
    const handing = handOverSession(backend.writes, session, ongoing, OSLO);
    const saving = saveClockOut(backend.writes, "u1", review("22:30"), OSLO);
    backend.release();
    expect(await handing).toBe(true);
    expect(await saving).toEqual({ status: "error", error: "sessionEnded" });
    expect(backend.rows()).toEqual(["b j2 2026-03-10 22:00-24:00", "s1 j1 2026-03-10 20:00-22:00"]);
    expect(clockSessionStore.get("u1")).toBeNull();
  });

  test("a hand-over that waited for a clock-out leaves the shift's start alone", async () => {
    const ongoing = { id: "b", revision: 1, job_id: "j1", shift_date: "2026-03-10", start_time: "22:00", end_time: "24:00" };
    const backend = server([{ ...ongoing }]);
    backend.hold();
    const saving = saveClockOut(backend.writes, "u1", review("22:30"), OSLO);
    const handing = handOverSession(backend.writes, session, ongoing, OSLO);
    backend.release();
    expect(await saving).toEqual({ status: "ok" });
    expect(await handing).toBe(true);
    // Moving the shift's start back to 20:00 would pay 20:00-22:30 twice.
    expect(backend.rows()).toEqual(["b j1 2026-03-10 22:00-24:00", "s1 j1 2026-03-10 20:00-22:30"]);
  });

  test("a clock-out whose id already saved with other times is not reported as saved", async () => {
    // The first Save stored 20:00-22:00 but its answer was lost; the second asks for 22:30.
    const backend = server([{ id: "s1", job_id: "j1", shift_date: "2026-03-10", start_time: "20:00", end_time: "22:00", revision: 1 }]);
    const outcome = await saveClockOut(backend.writes, "u1", review("22:30"), OSLO);
    expect(outcome).toEqual({ status: "error", error: "alreadySaved" });
    expect(backend.rows()).toEqual(["s1 j1 2026-03-10 20:00-22:00"]);
    // The session's id names a saved shift, so a further Save could only fail the same way.
    expect(clockSessionStore.get("u1")).toBeNull();
  });

  test("a retried clock-out that already saved the same shift is saved", async () => {
    const backend = server([{ id: "s1", job_id: "j1", shift_date: "2026-03-10", start_time: "20:00", end_time: "22:00", revision: 1 }]);
    expect(await saveClockOut(backend.writes, "u1", review("22:00"), OSLO)).toEqual({ status: "ok" });
    expect(clockSessionStore.get("u1")).toBeNull();
  });

  test("a review of a session that another tab ended and replaced saves nothing", async () => {
    // Another tab discarded s1 and clocked in again at 22:10 while this tab's review of s1 was open.
    const next: ClockSession = { ...session, id: "s2", startedAt: at("2026-03-10", "22:10"), createdAt: at("2026-03-10", "22:10") };
    clockSessionStore.save(next);
    const backend = server();
    expect(await saveClockOut(backend.writes, "u1", review("22:30"), OSLO)).toEqual({ status: "error", error: "sessionEnded" });
    expect(backend.rows()).toEqual([]);
    expect(clockSessionStore.get("u1")).toEqual(next);
  });
});
