import { computeShiftsInRange, shiftGrossPay, shiftNetPay, shiftTaxAmount } from "@payroll";
import type { FriendShift, SchedulePayload } from "./schedule";

/**
 * Prices a friend's shifts with the shared pay engine when the owner shares earnings.
 * iOS prices them with SharingComputeCore in the device's zone, so this uses the browser's.
 */
export function priceShifts(payload: SchedulePayload, shifts: FriendShift[], from: string, to: string): FriendShift[] {
  if (!payload.show_earnings) return shifts;
  const priced = computeShiftsInRange(
    {
      settings: payload.settings,
      jobs: payload.jobs,
      snapshots: payload.snapshots,
      shifts: payload.shifts,
      recurring: payload.recurring_shifts,
    },
    from,
    to,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const byId = new Map(priced.map((shift) => [shift.shift.id, shift]));
  return shifts.map((shift) => {
    const match = byId.get(shift.id);
    if (!match) return shift;
    return {
      ...shift,
      pay: { gross: shiftGrossPay(match), net: shiftNetPay(match), taxEnabled: match.taxEnabled, tax: shiftTaxAmount(match) },
    };
  });
}
