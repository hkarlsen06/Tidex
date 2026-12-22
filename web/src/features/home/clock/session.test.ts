import { describe, expect, test } from "bun:test";
import { shiftEndInstant } from "@payroll";
import {
  type ClockSession,
  clockOutShift,
  durationParts,
  endNowTime,
  findOngoingShift,
  handOver,
  handOverTarget,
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

  test("the review puts an end typed before the start on the next day", () => {
    const range = resolveReviewRange("22:00", "06:00", { start: at("2026-03-10", "22:00"), end: at("2026-03-10", "23:00") }, OSLO);
    expect(range.crossesMidnight).toBe(true);
    expect(durationParts(range.start, range.end)).toEqual({ hours: 8, minutes: 0 });
  });

  test("a session clocked out at midnight saves its end as 24:00 on its own day", () => {
    const start = at("2026-03-10", "22:00");
    const s = session(start);
    // The review's end field holds 24:00 as 00:00.
    const range = resolveReviewRange("22:00", "00:00", { start, end: at("2026-03-10", "23:00") }, OSLO);
    expect(range.crossesMidnight).toBe(false);
    expect(durationParts(range.start, range.end)).toEqual({ hours: 2, minutes: 0 });
    expect(clockOutShift(s, range.start, range.end, "j1", OSLO)).toEqual({
      shift: { id: "s1", job_id: "j1", shift_date: "2026-03-10", start_time: "22:00", end_time: "24:00" },
    });
    const shift = { shift_date: "2026-03-10", start_time: "22:00", end_time: "06:00" };
    expect(endNowTime(shift, at("2026-03-11", "00:00"), OSLO)).toEqual({ endTime: "24:00" });
  });

  test("a night across the spring DST change is one hour shorter", () => {
    const range = resolveReviewRange("22:00", "06:00", { start: at("2026-03-28", "22:00"), end: at("2026-03-29", "06:00") }, OSLO);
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

  test("an edited start goes before the end it was not moved past", () => {
    // Clocked in at 23:55, reviewed at 08:00 the next morning.
    const original = { start: at("2026-03-10", "23:55"), end: at("2026-03-11", "08:00") };
    const s = session(original.start);
    const midnight = resolveReviewRange("00:00", "08:00", original, OSLO);
    expect(durationParts(midnight.start, midnight.end)).toEqual({ hours: 8, minutes: 0 });
    expect(midnight.crossesMidnight).toBe(false);
    expect(clockOutShift(s, midnight.start, midnight.end, "j1", OSLO)).toEqual({
      shift: { id: "s1", job_id: "j1", shift_date: "2026-03-11", start_time: "00:00", end_time: "08:00" },
    });
    const earlier = resolveReviewRange("23:00", "08:00", original, OSLO);
    expect(clockOutShift(s, earlier.start, earlier.end, "j1", OSLO)).toEqual({
      shift: { id: "s1", job_id: "j1", shift_date: "2026-03-10", start_time: "23:00", end_time: "08:00" },
    });
  });

  // The same cases as ClockSessionRulesTests on iOS.
  test("correcting both clocked times keeps the shift on the night it was worked", () => {
    const review = (original: [number, number], start: string, end: string) => {
      const range = resolveReviewRange(start, end, { start: original[0], end: original[1] }, OSLO);
      return [range.start, range.end];
    };
    const mon = (time: string) => at("2026-03-10", time);
    const tue = (time: string) => at("2026-03-11", time);
    // Clocked in before midnight, started after it.
    expect(review([mon("23:50"), tue("08:30")], "00:10", "08:00")).toEqual([tue("00:10"), tue("08:00")]);
    // Clocked in after midnight, started before it.
    expect(review([tue("00:10"), tue("08:30")], "23:50", "08:00")).toEqual([mon("23:50"), tue("08:00")]);
    expect(review([mon("22:00"), tue("00:20")], "21:00", "23:45")).toEqual([mon("21:00"), mon("23:45")]);
    expect(review([tue("08:00"), tue("16:00")], "12:00", "20:00")).toEqual([tue("12:00"), tue("20:00")]);
    // A clock-out that was forgotten until the next morning.
    expect(review([mon("08:00"), tue("07:00")], "08:05", "16:00")).toEqual([mon("08:05"), mon("16:00")]);
  });

  test("correcting both times across midnight keeps the night when the clocks change", () => {
    const saved = (startedAt: number, endedAt: number, start: string, end: string) => {
      const range = resolveReviewRange(start, end, { start: startedAt, end: endedAt }, OSLO);
      return clockOutShift(session(startedAt), range.start, range.end, "j1", OSLO);
    };
    const row = (shift_date: string, start_time: string, end_time: string) => ({
      shift: { id: "s1", job_id: "j1", shift_date, start_time, end_time },
    });
    // Oslo skips 02:00-03:00 on 2026-03-29 and repeats it on 2026-10-25.
    expect(saved(at("2026-03-28", "23:50"), at("2026-03-29", "08:30"), "00:10", "08:00")).toEqual(row("2026-03-29", "00:10", "08:00"));
    expect(saved(at("2026-03-29", "00:10"), at("2026-03-29", "08:30"), "23:50", "08:00")).toEqual(row("2026-03-28", "23:50", "08:00"));
    expect(saved(at("2026-10-24", "23:50"), at("2026-10-25", "08:30"), "00:10", "08:00")).toEqual(row("2026-10-25", "00:10", "08:00"));
    expect(saved(at("2026-10-25", "00:10"), at("2026-10-25", "08:30"), "23:50", "08:00")).toEqual(row("2026-10-24", "23:50", "08:00"));
  });

  test("a night across the autumn clock change saves as its wall clocks show", () => {
    const start = at("2026-10-24", "22:00");
    const end = at("2026-10-25", "06:00");
    const range = resolveReviewRange("22:00", "06:00", { start, end }, OSLO);
    expect(durationParts(range.start, range.end)).toEqual({ hours: 9, minutes: 0 });
    expect(clockOutShift(session(start), range.start, range.end, "j1", OSLO)).toEqual({
      shift: { id: "s1", job_id: "j1", shift_date: "2026-10-24", start_time: "22:00", end_time: "06:00" },
    });
  });

  test("a session the clock change would save almost a day long is refused", () => {
    // Oslo repeats 02:00-03:00 on 2026-10-25: from the first 02:45 to the second 02:15 is 30
    // minutes, but a shift stored as 02:45-02:15 would be paid as 23.5 hours.
    const start = at("2026-10-25", "02:45");
    const end = at("2026-10-25", "02:15") + 60 * 60_000;
    const range = resolveReviewRange("02:45", "02:15", { start, end }, OSLO);
    expect(durationParts(range.start, range.end)).toEqual({ hours: 0, minutes: 30 });
    expect(range.crossesMidnight).toBe(false);
    expect(clockOutShift(session(start), range.start, range.end, "j1", OSLO)).toEqual({ error: "clockChanged" });
    // 23 hours 15 minutes across the spring change, stored as 03:30-03:45, would be paid as 15 minutes.
    const spring = at("2026-03-28", "03:30");
    expect(clockOutShift(session(spring), spring, at("2026-03-29", "03:45"), "j1", OSLO)).toEqual({ error: "clockChanged" });
  });

  test("a time edited in the repeated hour is the nearest such time on the session's side", () => {
    const start = at("2026-10-25", "02:45");
    const secondPass = (time: string) => at("2026-10-25", time) + 60 * 60_000;
    // The end typed as 02:15 is the second 02:15, the first one after the first 02:45.
    const edited = resolveReviewRange("02:45", "02:15", { start, end: secondPass("02:40") }, OSLO);
    expect(durationParts(edited.start, edited.end)).toEqual({ hours: 0, minutes: 30 });
    // A clock-in in the second pass keeps its instant; an end typed later that hour follows it.
    const late = resolveReviewRange("02:10", "02:50", { start: secondPass("02:10"), end: secondPass("02:30") }, OSLO);
    expect(durationParts(late.start, late.end)).toEqual({ hours: 0, minutes: 40 });
    // A start typed as 02:10 before an end at the second 02:15 is the second 02:10, and saves.
    const short = resolveReviewRange("02:10", "02:15", { start, end: secondPass("02:15") }, OSLO);
    expect(durationParts(short.start, short.end)).toEqual({ hours: 0, minutes: 5 });
    expect(clockOutShift(session(start), short.start, short.end, "j1", OSLO)).toEqual({
      shift: { id: "s1", job_id: "j1", shift_date: "2026-10-25", start_time: "02:10", end_time: "02:15" },
    });
  });

  test("ending a shift now in the repeated hour is refused when pay would read the end as the next day", () => {
    // A shift scheduled from 02:45 on 2026-10-25 ended at the second 02:15 has run 30 minutes,
    // but a row 02:45-02:15 would be paid as 23.5 hours.
    const shift = { shift_date: "2026-10-25", start_time: "02:45", end_time: "05:00" };
    const secondPass = (time: string) => at("2026-10-25", time) + 60 * 60_000;
    expect(endNowTime(shift, secondPass("02:15"), OSLO)).toEqual({ error: "clockChangedEndNow" });
    expect(endNowTime(shift, secondPass("02:55"), OSLO)).toEqual({ endTime: "02:55" });
    // A night shift ended after midnight still ends the next day, across the change too.
    const night = { shift_date: "2026-10-24", start_time: "22:00", end_time: "06:00" };
    expect(endNowTime(night, secondPass("02:15"), OSLO)).toEqual({ endTime: "02:15" });
  });

  test("a hand-over saves the time before an overnight shift that can't take its start", () => {
    // Clocked in at 00:30 and never out; the 23:00-01:00 shift that day would become 00:30-01:00.
    const overnight = { shift_date: "2026-03-10", start_time: "23:00", end_time: "01:00", job_id: "j2" };
    expect(handOver({ ...session(at("2026-03-10", "00:30")), jobId: "j2" }, overnight, OSLO)).toEqual({
      kind: "split",
      shifts: [{ id: "s1", job_id: "j2", shift_date: "2026-03-10", start_time: "00:30", end_time: "23:00" }],
    });
    expect(handOver({ ...session(at("2026-03-10", "22:40")), jobId: "j2" }, overnight, OSLO)).toEqual({ kind: "backfill", start: "22:40" });
    expect(handOver({ ...session(at("2026-03-10", "08:40")), jobId: "j2" }, { ...overnight, start_time: "09:00", end_time: "17:00" }, OSLO)).toEqual({
      kind: "backfill",
      start: "08:40",
    });
  });

  test("a clock-in before a shift ending at midnight moves the shift's start back", () => {
    const evening = { shift_date: "2026-03-10", start_time: "18:00", end_time: "24:00", job_id: "j1" };
    expect(handOver(session(at("2026-03-10", "17:30")), evening, OSLO)).toEqual({ kind: "backfill", start: "17:30" });
  });

  test("a clock-in the shift already covers needs no hand-over", () => {
    const night = { shift_date: "2026-03-10", start_time: "22:00", end_time: "06:00", job_id: "j1" };
    expect(handOver(session(at("2026-03-11", "01:00")), night, OSLO)).toEqual({ kind: "clear" });
    expect(handOver(session(at("2026-03-10", "22:15")), night, OSLO)).toEqual({ kind: "clear" });
  });

  test("a clock-in the day before a shift saves only the time up to the shift's start", () => {
    // Clocked in at 23:30 before a stored 00:00-08:00 shift: 8.5 hours worked, not 16.5 paid.
    const early = { shift_date: "2026-03-11", start_time: "00:00", end_time: "08:00", job_id: "j2" };
    const next = handOver({ ...session(at("2026-03-10", "23:30")), jobId: null }, early, OSLO);
    expect(next).toEqual({
      kind: "split",
      shifts: [{ id: "s1", job_id: "j2", shift_date: "2026-03-10", start_time: "23:30", end_time: "24:00" }],
    });
    if (next.kind !== "split") return;
    const [saved] = next.shifts;
    expect(shiftEndInstant(saved!.shift_date, saved!.start_time, saved!.end_time, OSLO)?.getTime()).toBe(at("2026-03-11", "00:00"));
  });

  test("a clock-in on another job keeps its time on that job when a shift takes over", () => {
    // Clocked in on j1 at 20:00; a 22:00-24:00 shift on j2 synced from another device.
    const evening = { shift_date: "2026-03-10", start_time: "22:00", end_time: "24:00", job_id: "j2" };
    expect(handOver(session(at("2026-03-10", "20:00")), evening, OSLO)).toEqual({
      kind: "split",
      shifts: [{ id: "s1", job_id: "j1", shift_date: "2026-03-10", start_time: "20:00", end_time: "22:00" }],
    });
    // A clock-in on j1 inside a j2 shift that began earlier is not j2's time, so it runs on.
    expect(handOver(session(at("2026-03-10", "22:15")), evening, OSLO)).toEqual({ kind: "keep" });
    // A clock-in without a job is the shift's.
    expect(handOver({ ...session(at("2026-03-10", "20:00")), jobId: null }, evening, OSLO)).toEqual({ kind: "backfill", start: "20:00" });
  });

  test("a hand-over goes to a running shift on the session's job before an earlier one on another job", () => {
    // Clocked in on j1 at 22:15, inside a 22:00-24:00 j2 shift; a 23:00-01:00 j1 shift synced in.
    const other = { id: "b", job_id: "j2", shift_date: "2026-03-10", start_time: "22:00", end_time: "24:00" };
    const own = { id: "a", job_id: "j1", shift_date: "2026-03-10", start_time: "23:00", end_time: "01:00" };
    const late = session(at("2026-03-10", "22:15"));
    expect(handOverTarget([other, own], late, at("2026-03-10", "22:30"), OSLO)).toBe(other);
    // Kept beside j2's shift, the session would save 22:15-23:30 over j1's own shift at clock-out.
    const target = handOverTarget([other, own], late, at("2026-03-10", "23:05"), OSLO);
    expect(target).toBe(own);
    expect(handOver(late, target!, OSLO)).toEqual({ kind: "backfill", start: "22:15" });
    // Clocked in on j1 at 20:00 and back at 22:10 with j2 21:00-23:00 and j1 22:00-02:00 both running:
    // a split at j2's start would save 20:00-21:00 and lose j1's 21:00-22:00.
    const early = session(at("2026-03-10", "20:00"));
    const shifts = [
      { ...other, start_time: "21:00", end_time: "23:00" },
      { ...own, start_time: "22:00", end_time: "02:00" },
    ];
    const reopened = handOverTarget(shifts, early, at("2026-03-10", "22:10"), OSLO);
    expect(reopened).toBe(shifts[1]);
    expect(handOver(early, reopened!, OSLO)).toEqual({ kind: "backfill", start: "20:00" });
    // A session without a job takes the earliest running shift.
    expect(handOverTarget(shifts, { ...early, jobId: null }, at("2026-03-10", "22:10"), OSLO)).toBe(shifts[0]);
  });

  test("a hand-over across the spring clock change saves the time before the shift a day at a time", () => {
    // From 02:30 on 2026-03-28 to 03:00 the next day is 23.5 hours, as Oslo skips 02:00-03:00 on
    // 2026-03-29. One row 02:30-03:00 would be paid as 30 minutes.
    const startedAt = at("2026-03-28", "02:30");
    const morning = { shift_date: "2026-03-29", start_time: "03:00", end_time: "08:00", job_id: "j1" };
    const next = handOver(session(startedAt), morning, OSLO);
    expect(next.kind).toBe("split");
    if (next.kind !== "split") return;
    expect(next.shifts.map((s) => `${s.shift_date} ${s.start_time}-${s.end_time} ${s.job_id}`)).toEqual([
      "2026-03-28 02:30-24:00 j1",
      "2026-03-29 00:00-03:00 j1",
    ]);
    // The rows cover the session's 23.5 hours with no gap or overlap. Pay counts wall-clock minutes
    // for any row across the change, as for a 22:00-06:00 night, so these two pay 24.5 hours.
    const covered = next.shifts.reduce((sum, s) => sum + shiftEndInstant(s.shift_date, s.start_time, s.end_time, OSLO)!.getTime() - instantAt(s.shift_date, s.start_time, OSLO), 0);
    expect(covered).toBe(at("2026-03-29", "03:00") - startedAt);
    // The first piece has the session's id; the next one's id is the same on a retry.
    const [first, second] = next.shifts;
    expect(first!.id).toBe("s1");
    expect(second!.id).not.toBe("s1");
    expect(handOver(session(startedAt), morning, OSLO)).toEqual(next);
  });
});
