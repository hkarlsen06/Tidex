import { describe, expect, test } from "bun:test";
import { priceFriendShifts } from "./pay";
import type { SchedulePayload } from "./schedule";

const rule = { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 50 };
const payload = (shifts: { id: string; shift_date: string; start_time: string; end_time: string }[]) =>
  ({
    owner_time_zone: "Europe/Oslo",
    show_earnings: true,
    settings: { payroll_day: 20 },
    jobs: [{ id: "job", name: "Job", currency: "kr", is_default: true, sort_order: 0 }],
    snapshots: [
      {
        id: "pay",
        job_id: "job",
        hourly_wage: 100,
        supplements: { rules: [] },
        tax_enabled: false,
        break_enabled: false,
        overtime: { enabled: true, weeklyThresholdHours: 9, rules: [rule, { ...rule, appliesOnHolidays: true }] },
      },
    ],
    shifts: shifts.map((s) => ({ ...s, job_id: "job" })),
    recurring_shifts: [],
  }) as unknown as SchedulePayload;

describe("a week split across two month payloads", () => {
  const may = payload([{ id: "sunday", shift_date: "2026-05-31", start_time: "22:00", end_time: "02:00" }]);
  const june = payload([{ id: "monday", shift_date: "2026-06-01", start_time: "08:00", end_time: "16:00" }]);

  test("Monday is priced with the Sunday night hours that carry into its week", () => {
    const [monday] = priceFriendShifts([may, june], "2026-06-01", "2026-06-07");
    expect(monday.pay?.gross).toBe(850);
  });

  test("the Sunday row is dropped from the result when it is outside the range", () => {
    expect(priceFriendShifts([may, june], "2026-06-01", "2026-06-07").map((s) => s.id)).toEqual(["monday"]);
  });
});
