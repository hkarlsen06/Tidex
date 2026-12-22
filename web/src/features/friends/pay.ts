import { computeShiftsInRange, partitionConflicts, type PricedShift, shiftGrossPay, shiftNetPay, shiftTaxAmount } from "@payroll";
import { type FriendShift, type SchedulePayload, shiftsInRange } from "./schedule";

/**
 * Prices a friend's shifts with the shared pay engine. The amounts count only when the owner
 * shares earnings; without them the engine still gives the paid hours.
 * iOS prices them with SharingComputeCore in the device's zone, so this uses the browser's.
 */
export function priceShifts(payload: SchedulePayload, shifts: FriendShift[], from: string, to: string): FriendShift[] {
  let priced: PricedShift[];
  try {
    priced = computeShiftsInRange(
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
  } catch (error) {
    // The server blanks pay inputs it doesn't share; the times still show.
    if (payload.show_earnings) throw error;
    return shifts;
  }
  const excludedIds = partitionConflicts(priced).analysis.excludedIds;
  const byId = new Map(priced.map((shift) => [shift.shift.id, shift]));
  return shifts.map((shift) => {
    const match = byId.get(shift.id);
    if (!match) return shift;
    // The engine prices every shift for its hours; the owner's pay stays out unless shared.
    const pay = payload.show_earnings
      ? { gross: shiftGrossPay(match), net: shiftNetPay(match), taxEnabled: match.taxEnabled, tax: shiftTaxAmount(match) }
      : null;
    return { ...shift, pay, excluded: pay !== null && excludedIds.has(shift.id), priced: match };
  });
}

/**
 * Prices the shifts in [from, to] from every loaded month payload at once. Overtime sums a whole
 * week, so a week split across two payloads would be priced short if each were priced alone.
 */
export function priceFriendShifts(payloads: SchedulePayload[], from: string, to: string): FriendShift[] {
  if (payloads.length === 0) return [];
  const rows = new Map(payloads.flatMap((payload) => payload.shifts).map((shift) => [shift.id, shift]));
  const merged = { ...payloads[payloads.length - 1], shifts: [...rows.values()] };
  return priceShifts(merged, shiftsInRange(merged, from, to), from, to);
}
