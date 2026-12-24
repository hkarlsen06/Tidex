import { z } from "zod";
import { signedInUser } from "@/app/storage";
import { isRealDate } from "@/features/schedule/linkSearch";
import { type AddDraft, emptyDraft, hasContent } from "./model";

// Zod probes for eval before its first parse, and the CSP's refusal shows as a violation in the console.
z.config({ jitless: true });

/** How long an unsaved form is kept (ShiftDraft.expiryDuration). */
export const DRAFT_TTL_MS = 60 * 60 * 1000;
export const DRAFT_SAVE_DELAY_MS = 500;
// One slot per user, so an admin's own draft survives what they do in an impersonated account.
const key = (userId: string) => `tidex.addShiftDraft.${userId}`;

const date = z.string().refine(isRealDate);
const time = z.string().regex(/^\d{2}:\d{2}$/);
const endCondition = z.union([
  z.null(),
  z.object({ type: z.literal("months"), value: z.number().int().min(1) }),
  z.object({ type: z.literal("years"), value: z.number().int().min(1) }),
  z.object({ type: z.literal("end_date"), date }),
]);

const schema = z.object({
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

/**
 * A picked job is worth keeping too, as iOS counts it. The job the form stands in by itself is
 * not in `jobId`, so an untouched form is not stored.
 */
const worthKeeping = (draft: AddDraft, today: string) => draft.jobId !== null || hasContent(draft, today);

/** The unsent form this person left, if it is under an hour old and still holds something. */
export function loadDraft(userId: string, today: string, now = Date.now()): AddDraft | null {
  try {
    const raw = storage()?.getItem(key(userId));
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const { savedAt, draft } = parsed.data;
    if (now - savedAt > DRAFT_TTL_MS || !worthKeeping(draft as AddDraft, today)) return null;
    return draft as AddDraft;
  } catch {
    return null;
  }
}

export const clearDraft = (userId: string) => {
  try {
    storage()?.removeItem(key(userId));
  } catch {}
};

/** Stores the form, or removes the stored one when it holds nothing. */
export function saveDraft(userId: string, draft: AddDraft, today: string, now = Date.now()) {
  if (!worthKeeping(draft, today)) return clearDraft(userId);
  try {
    storage()?.setItem(key(userId), JSON.stringify({ savedAt: now, draft }));
  } catch {}
}

/**
 * `saveDraft` for one open form. It writes nothing once sign-out has cleared this browser or
 * another account has taken it over, since the form closes, and saves, only after that.
 */
export function draftSaver(userId: string) {
  const owner = signedInUser.get();
  return (draft: AddDraft, today: string) => {
    if (signedInUser.get() === owner) saveDraft(userId, draft, today);
  };
}

/** OnboardingFirstShiftCarryoverStore.moveToAddShiftDraft: the demo shift as the Add form's draft. False when it holds nothing. */
export function saveCarriedShiftAsDraft(userId: string, shift: { dates: string[]; startTime: string; endTime: string }, today: string) {
  const draft = { ...emptyDraft(today), dates: shift.dates, start: shift.startTime, end: shift.endTime };
  saveDraft(userId, draft, today);
  return hasContent(draft, today);
}
