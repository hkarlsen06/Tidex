import type { BreakAudit, BreakMethod, PauseWindow, WagePeriod } from "./types";

const DAY_MINUTES = 24 * 60;

/**
 * Where a `fixed_offset` break starts, in minutes after the shift starts. The break keeps its
 * full length, so a shift that ends before the break would end moves the break back to end with
 * the shift. A missing or invalid offset does the same.
 */
export function fixedBreakStartMinute(
  offsetMinutes: number | null | undefined,
  shiftMinutes: number,
  breakMinutes: number,
): number {
  const latest = Math.max(0, shiftMinutes - breakMinutes);
  if (offsetMinutes == null || !Number.isFinite(offsetMinutes)) return latest;
  return Math.min(Math.max(0, Math.round(offsetMinutes)), latest);
}

/** A clock time for minutes after the shift date's midnight. An end on midnight reads 24:00. */
function clockTime(minutes: number, isEnd: boolean): PauseWindow["start"] {
  const normalized = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  if (isEnd && minutes > 0 && normalized === 0) return "24:00";
  const hours = Math.floor(normalized / 60);
  const rest = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}` as PauseWindow["start"];
}

/** Removes [from, to) from contiguous periods, keeping every other minute at its own rates. */
function removeInterval(periods: WagePeriod[], from: number, to: number): WagePeriod[] {
  return periods.flatMap((period) => {
    if (to <= period.fromMin || from >= period.toMin) return [period];
    const parts: WagePeriod[] = [];
    if (from > period.fromMin) parts.push({ ...period, toMin: from });
    if (to < period.toMin) parts.push({ ...period, fromMin: to });
    return parts;
  });
}

export function applyBreakDeduction(
  periods: WagePeriod[],
  method: BreakMethod,
  thresholdHours: number,
  deductionHours: number,
  offsetMinutes?: number | null,
): { periods: WagePeriod[]; audit: BreakAudit } {
  const totalMinutes = periods.reduce((s, p) => s + Math.max(0, p.toMin - p.fromMin), 0);
  const totalHours = totalMinutes / 60;
  thresholdHours = Number.isFinite(thresholdHours) ? Math.max(0, thresholdHours) : totalHours;

  // Only deduct if shift exceeds threshold
  const sanitizedDeduction = Number.isFinite(deductionHours)
    ? Math.min(Math.max(0, deductionHours), totalHours) : 0;
  const toDeduct = method !== "none" && totalHours > thresholdHours ? sanitizedDeduction : 0;

  let adjusted = periods.map(p => ({ ...p }));
  const notes: string[] = [];
  let appliedPauseWindows: PauseWindow[] | undefined;

  if (toDeduct > 0 && method !== "none") {
    let remaining = Math.round(toDeduct * 60);

    if (method === "end_of_shift") {
      // subtract from the tail
      for (let i = adjusted.length - 1; i >= 0 && remaining > 0; i--) {
        const span = adjusted[i].toMin - adjusted[i].fromMin;
        const cut = Math.min(span, remaining);
        adjusted[i].toMin -= cut;
        remaining -= cut;
      }
      notes.push("Deducted at end of shift");
    } else if (method === "proportional") {
      // Deduct exact proportional fractions (not rounded to minutes)
      for (let i = 0; i < adjusted.length; i++) {
        const span = adjusted[i].toMin - adjusted[i].fromMin;
        const proportion = span / totalMinutes;
        const cutMinutes = proportion * toDeduct * 60;
        adjusted[i].toMin -= cutMinutes;
      }
      notes.push("Deducted proportionally across periods");
    } else if (method === "base_only") {
      // prefer periods with lowest supplement
      const order = adjusted
        .map((p, idx) => ({ idx, supplement: p.supplementRate }))
        .sort((a, b) => a.supplement - b.supplement)
        .map(o => o.idx);
      for (const i of order) {
        if (remaining <= 0) break;
        const span = adjusted[i].toMin - adjusted[i].fromMin;
        const cut = Math.min(span, remaining);
        adjusted[i].toMin -= cut;
        remaining -= cut;
      }
      notes.push("Deducted from base/lowest supplement periods first");
    } else if (method === "fixed_offset") {
      // The break is a real clock interval, so it removes the rates paid in those minutes.
      const shiftStart = adjusted[0].fromMin;
      const from = shiftStart + fixedBreakStartMinute(offsetMinutes, totalMinutes, remaining);
      const to = from + remaining;
      adjusted = removeInterval(adjusted, from, to);
      appliedPauseWindows = [{ start: clockTime(from, false), end: clockTime(to, true) }];
      notes.push("Deducted at a fixed time after shift start");
    }
    // trim empty periods
    adjusted = adjusted.filter(p => p.toMin > p.fromMin);
  }

  const paidMinutes = adjusted.reduce((sum, period) => sum + Math.max(0, period.toMin - period.fromMin), 0);
  const deductedHours = Math.max(0, totalMinutes - paidMinutes) / 60;
  const audit: BreakAudit = {
    method,
    thresholdHours,
    deductedHours,
    source: deductedHours > 0 ? "automatic_break" : "none",
    ...(appliedPauseWindows && deductedHours > 0 ? { appliedPauseWindows } : {}),
    notes,
  };
  return { periods: adjusted, audit };
}
