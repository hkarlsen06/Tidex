import { describe, expect, test } from "bun:test";
import {
  type ClockSession,
  clockOutShift,
  durationParts,
  findOngoingShift,
  instantAt,
  minuteAligned,
  resolveReviewRange,
  runningShift,
  sessionShiftSoFar,
} from "./session";

const OSLO = "Europe/Oslo";
const at = (date: string, time: string) => instantAt(date, time, OSLO);

const session = (startedAt: number): ClockSession => ({ id: "s1", userId: "u1", jobId: "j1", startedAt, createdAt: startedAt });

describe("clock session", () => {
  test("clock-in rounds down to the local minute", () => {
    const tapped = at("2026-03-10", "09:41") + 42_500;
    expect(minuteAligned(tapped)).toBe(at("2026-03-10", "09:41"));
  });

  test("clock-in in the hour that repeats when clocks go back keeps its instant", () => {
    // Oslo repeats 02:00-03:00 on 2026-10-25; instantAt picks the first pass, so add an hour.
    const secondPass = at("2026-10-25", "02:30") + 60 * 60_000;
    expect(minuteAligned(secondPass + 15_000)).toBe(secondPass);
  });

  test("a session past midnight keeps its start date and runs to now", () => {
    const shift = sessionShiftSoFar(session(at("2026-03-10", "22:15")), at("2026-03-11", "01:05") + 30_000, OSLO);
    expect(shift).toMatchObject({ id: "s1", shift_date: "2026-03-10", start_time: "22:15", end_time: "01:05" });
  });

  test("the review puts an end before the start on the next day", () => {
    const range = resolveReviewRange("2026-03-10", "22:00", "06:00", OSLO);
    expect(range.crossesMidnight).toBe(true);
    expect(durationParts(range.start, range.end)).toEqual({ hours: 8, minutes: 0 });
  });

  test("a night across the spring DST change is one hour shorter", () => {
    const range = resolveReviewRange("2026-03-28", "22:00", "06:00", OSLO);
    expect(durationParts(range.start, range.end)).toEqual({ hours: 7, minutes: 0 });
  });

  test("clock-out saves the session's id on the start's date", () => {
    const s = session(at("2026-03-10", "22:00"));
    const result = clockOutShift(s, s.startedAt, at("2026-03-11", "02:30"), "j2", OSLO);
    expect(result).toEqual({
      shift: { id: "s1", job_id: "j2", shift_date: "2026-03-10", start_time: "22:00", end_time: "02:30" },
    });
  });

  test("clock-out refuses 24 hours or more, an empty range, and a missing session", () => {
    const s = session(at("2026-03-10", "08:00"));
    expect(clockOutShift(s, s.startedAt, at("2026-03-11", "08:00"), "j1", OSLO)).toEqual({ error: "maxDurationExceeded" });
    expect(clockOutShift(s, s.startedAt, s.startedAt, "j1", OSLO)).toEqual({ error: "invalidRange" });
    expect(clockOutShift(null, s.startedAt, s.startedAt + 60_000, "j1", OSLO)).toEqual({ error: "noActiveSession" });
  });

  test("a stored overnight shift from yesterday is still running after midnight", () => {
    const shifts = [
      { id: "a", shift_date: "2026-03-10", start_time: "22:00:00", end_time: "06:00:00" },
      { id: "b", shift_date: "2026-03-11", start_time: "08:00:00", end_time: "16:00:00" },
    ];
    expect(findOngoingShift(shifts, at("2026-03-11", "03:00"), OSLO)?.id).toBe("a");
    expect(findOngoingShift(shifts, at("2026-03-11", "07:00"), OSLO)).toBeNull();
    expect(findOngoingShift(shifts, at("2026-03-11", "15:59"), OSLO)?.id).toBe("b");
  });

  test("ending a running recurring shift leaves an overlapping stored shift alone", () => {
    // A recurring 08:00-16:00 and a stored 09:00-17:00 both run at 10:00; Home features the 08:00 one.
    const stored = [{ id: "stored", shift_date: "2026-03-11", start_time: "09:00:00", end_time: "17:00:00" }];
    const recurring = { shift: { id: "virtual-r1-2026-03-11", recurring_id: "r1", shift_date: "2026-03-11", start_time: "08:00", end_time: "16:00" } };
    const now = at("2026-03-11", "10:00");
    expect(runningShift(stored, [recurring], now, OSLO)).toEqual({ kind: "persisted", shift: stored[0] });
    expect(runningShift(stored, [recurring], now, OSLO, recurring.shift.id)).toEqual({ kind: "computed", shift: recurring });
    expect(runningShift(stored, [recurring], now, OSLO, "stored")).toEqual({ kind: "persisted", shift: stored[0] });
    // Once the chosen shift has ended there is nothing to end, even while another one runs.
    expect(runningShift(stored, [recurring], at("2026-03-11", "16:30"), OSLO, recurring.shift.id)).toBeNull();
  });
});
