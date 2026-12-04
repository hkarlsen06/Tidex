import { z } from "zod";
import { type AddDraft, emptyDraft, hasContent } from "./model";

/** How long an unsaved form is kept (ShiftDraft.expiryDuration). */
export const DRAFT_TTL_MS = 60 * 60 * 1000;
export const DRAFT_SAVE_DELAY_MS = 500;
const KEY = "tidex.addShiftDraft";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^\d{2}:\d{2}$/);
const endCondition = z.union([
  z.null(),
  z.object({ type: z.literal("months"), value: z.number().int().min(1) }),
  z.object({ type: z.literal("years"), value: z.number().int().min(1) }),
  z.object({ type: z.literal("end_date"), date }),
]);

const schema = z.object({
  userId: z.string(),
  savedAt: z.number(),
  draft: z.object({
    mode: z.enum(["single", "events", "recurring"]),
    start: time.nullable(),
    end: time.nullable(),
    jobId: z.string().nullable(),
    dates: z.array(date),
    days: z.partialRecord(z.enum(["0", "1", "2", "3", "4", "5", "6"]), date),
    interval: z.number().int().min(0).max(8),
    endCondition,
    event: z.object({
      note: z.string(),
      allDay: z.boolean(),
      date,
      startDate: date,
      endDate: date,
      reminders: z.array(z.number().int().min(0)),
      anchorTime: time.nullable(),
    }),
    rowIds: z.record(z.string(), z.string()).optional(),
  }),
});

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** The unsent form this person left, if it is under an hour old and still holds something. */
export function loadDraft(userId: string, today: string, now = Date.now()): AddDraft | null {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const { savedAt, draft, userId: owner } = parsed.data;
    if (owner !== userId || now - savedAt > DRAFT_TTL_MS || !hasContent(draft as AddDraft, today)) return null;
    return draft as AddDraft;
  } catch {
    return null;
  }
}

export const clearDraft = () => {
  try {
    storage()?.removeItem(KEY);
  } catch {}
};

/** Stores the form, or removes the stored one when it holds nothing. */
export function saveDraft(userId: string, draft: AddDraft, today: string, now = Date.now()) {
  if (!hasContent(draft, today)) return clearDraft();
  try {
    storage()?.setItem(KEY, JSON.stringify({ userId, savedAt: now, draft }));
  } catch {}
}

/** OnboardingFirstShiftCarryoverStore.moveToAddShiftDraft: the demo shift as the Add form's draft. False when it holds nothing. */
export function saveCarriedShiftAsDraft(userId: string, shift: { dates: string[]; startTime: string; endTime: string }, today: string) {
  const draft = { ...emptyDraft(today), dates: shift.dates, start: shift.startTime, end: shift.endTime };
  saveDraft(userId, draft, today);
  return hasContent(draft, today);
}
