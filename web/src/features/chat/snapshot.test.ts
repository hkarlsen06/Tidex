import { expect, test } from "bun:test";
import { computeShiftsForMonth, type PayrollInput } from "@payroll";
import { metadataError } from "@convex/lib/messaging";
import { buildSnapshot, forwardedSnapshot, snapshotMetadata } from "./snapshot";

const OWNER = "0f6c1a52-6d0b-4c4f-9a43-3b1d2e8f7a10";
const FRIEND = "7d2e4b1c-1f3a-4e5b-8c9d-0a1b2c3d4e5f";

/** One 4-hour shift at 250 an hour with 30 % tax, priced by the real engine. */
function pricedShift(start = "08:00", end = "12:00") {
  const input: PayrollInput = {
    settings: { payroll_day: 20 },
    jobs: [{ id: "job", name: "Cafe", currency: "kr", is_default: true, sort_order: 0 }],
    snapshots: [
      { id: "snap", job_id: "job", hourly_wage: 250, supplements: { rules: [] }, tax_enabled: true, tax_percentage: 30, break_enabled: false },
    ],
    shifts: [{ id: "3a5c7e9b-2d4f-4a6b-8c0d-1e2f3a4b5c6d", job_id: "job", shift_date: "2026-03-02", start_time: start, end_time: end }],
    recurring: [],
  };
  const [shift] = computeShiftsForMonth(input, 2026, 3, "Europe/Oslo");
  return shift!;
}

const source = (shift = pricedShift()) => ({
  shift,
  jobName: "Cafe",
  jobColorHex: "#336699",
  currency: "kr",
  owner: { id: OWNER, displayName: "Ola", avatarUrl: null },
});

test("a recipient who may see the owner's earnings gets the engine's pay", async () => {
  const snapshot = await buildSnapshot(source(), true);
  expect(snapshot.includes_earnings).toBe(true);
  expect(snapshot.gross_pay).toBe(1000);
  expect(snapshot.net_pay).toBe(700);
});

test("a recipient who may not see the owner's earnings gets no pay figures", async () => {
  const snapshot = await buildSnapshot(source(), false);
  expect(snapshot.includes_earnings).toBe(false);
  expect(snapshot.gross_pay).toBeNull();
  expect(snapshot.net_pay).toBeNull();
  expect(snapshot.paid_hours).toBe(4);
});

test("forwarding keeps the pay only for the owner sending to someone who may see it", async () => {
  const mine = await buildSnapshot(source(), true);
  expect(forwardedSnapshot(mine, OWNER, true)).toEqual(mine);

  for (const forwarded of [forwardedSnapshot(mine, OWNER, false), forwardedSnapshot(mine, FRIEND, true), forwardedSnapshot(mine, FRIEND, false)]) {
    expect(forwarded.includes_earnings).toBe(false);
    expect(forwarded.gross_pay).toBeNull();
    expect(forwarded.net_pay).toBeNull();
    expect(forwarded.shift_date).toBe(mine.shift_date);
  }
});

test("a shift ending at midnight goes out as ending at 00:00, which the server takes", async () => {
  const snapshot = await buildSnapshot(source(pricedShift("18:00", "24:00")), true);
  expect([snapshot.start_time, snapshot.end_time, snapshot.paid_hours]).toEqual(["18:00", "00:00", 6]);
  expect(metadataError(snapshotMetadata(snapshot))).toBeNull();
});
