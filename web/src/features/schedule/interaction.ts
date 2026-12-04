import { planDeletion } from "@/features/shifts/occurrences";
import type { PricedShift } from "@/features/shifts/pricing";

/** What the screen is doing with the grid: one state at a time. */
export type Interaction =
  | { kind: "idle" }
  | { kind: "selecting"; dates: readonly string[] }
  | { kind: "copying"; source: PricedShift; targets: readonly string[] }
  | { kind: "moving"; source: PricedShift };

export const IDLE: Interaction = { kind: "idle" };

/** `dates` with `date` added or removed, in date order. */
export function toggled(dates: readonly string[], date: string): string[] {
  return dates.includes(date) ? dates.filter((d) => d !== date) : [...dates, date].sort();
}

/** `dates` plus the ones in `visited` that can be selected, in date order. */
export function withDragged(dates: readonly string[], visited: readonly string[], selectable: (date: string) => boolean): string[] {
  return [...new Set([...dates, ...visited.filter(selectable)])].sort();
}

/** A copy's target dates: tapping one toggles it, the source's own date never counts. */
export function toggledTarget(state: Extract<Interaction, { kind: "copying" }>, date: string): Interaction {
  if (date === state.source.shift.shift_date) return state;
  return { ...state, targets: toggled(state.targets, date) };
}

/** Only a stored shift can move; an occurrence belongs to its pattern. */
export const canMove = (shift: PricedShift) => !shift.shift.recurring_id;

/** The date a moved shift lands on, or null when the tap cancels the move (the source's own date). */
export const moveTarget = (source: PricedShift, date: string) => (date === source.shift.shift_date ? null : date);

/** What a delete will do to the shifts of the selected dates, for the confirm text. */
export function deletionSummary(shifts: readonly PricedShift[]) {
  const plan = planDeletion(shifts.map((s) => s.shift));
  const occurrences = [...plan.exclude.values()].reduce((sum, dates) => sum + dates.length, 0);
  return { count: shifts.length, stored: plan.remove.length, occurrences, recurring: occurrences > 0 };
}
