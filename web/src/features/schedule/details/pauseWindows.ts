import { type CustomPauseWindows, normalizeCustomPauseWindows, type PauseWindow } from "@payroll";
import { storedEndTime } from "@/features/shifts/time";

// CustomPauseWindowsEditorSheet's rules and PauseWindowSupport.isWithinShift.

export type PauseDraft = { key: string; start: string | null; end: string | null };

const minutesOf = (time: string) => {
  const [hours, minutes] = time.slice(0, 5).split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
};

/** Minutes a window lasts; one that ends at or before its start runs past midnight. */
export function pauseMinutes(start: string, end: string): number {
  const from = minutesOf(start);
  let to = minutesOf(end);
  if (to <= from) to += 24 * 60;
  return to - from;
}

/** Whether a window lies inside the shift, also when the window is after midnight on an overnight shift. */
export function isWithinShift(window: PauseWindow, shiftStart: string, shiftEnd: string): boolean {
  const normalized = normalizeCustomPauseWindows({ windows: [window] })?.windows[0];
  if (!normalized) return false;
  const start = minutesOf(shiftStart);
  let end = minutesOf(shiftEnd);
  if (end <= start) end += 24 * 60;
  const from = minutesOf(normalized.start);
  let to = minutesOf(normalized.end);
  if (to <= from) to += 24 * 60;
  return [0, 24 * 60].some((base) => from + base >= start && to + base <= end);
}

export type PauseValidation =
  | { ok: true; windows: CustomPauseWindows | null }
  | { ok: false; reason: "setTimes" | "differentTime" | "uniqueWindows" | "withinShift" | "unchanged" };

/**
 * What the editor would save. With no drafts it saves "none" only when the shift had windows
 * before. The reasons map to the `shifts.pause.editor.validation.*` keys (and the Add screen's
 * "set times" key).
 */
export function validatePauseDrafts(
  drafts: readonly PauseDraft[],
  shift: { start: string; end: string },
  hadWindows: boolean,
): PauseValidation {
  if (drafts.length === 0) return hadWindows ? { ok: true, windows: null } : { ok: false, reason: "unchanged" };
  if (drafts.some((draft) => !draft.start || !draft.end)) return { ok: false, reason: "setTimes" };
  // An end at midnight closes the window's day, so it saves as 24:00, like a shift and like iOS.
  const windows = drafts.map((draft) => ({ start: draft.start!, end: storedEndTime(draft.end!, draft.start!) }));
  const normalized = normalizeCustomPauseWindows({ windows } as CustomPauseWindows);
  if (!normalized) return { ok: false, reason: "differentTime" };
  if (normalized.windows.length !== drafts.length) return { ok: false, reason: "uniqueWindows" };
  if (!normalized.windows.every((window) => isWithinShift(window, shift.start, shift.end))) return { ok: false, reason: "withinShift" };
  return { ok: true, windows: normalized };
}
