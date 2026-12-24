import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { cancelShiftsAdded, queueShiftsAdded } from "./lib/notify";
import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { isValidISODate } from "./lib/shared/payroll/dates";
import type { EndCondition, RecurringDraft, SelectedDays } from "./lib/shared/recurring/types";
import { generateVirtualShiftsForMonth } from "./lib/shared/recurring/utils";
import { rulesWithMidnightEnds } from "./lib/shared/payroll/midnightEnds";
import { cleanTime } from "./lib/shared/timeUtils";
import { reject, requireExpectedUser, requireLiveJob, syncedTable } from "./lib/syncWrite";
import { recurringWrites } from "./recurringShifts";

const shifts = syncedTable("user_shifts", {
  canonicalize: (shift, _prev, changed) => {
    const rules = changed.has("custom_supplements") ? rulesWithMidnightEnds(shift.custom_supplements) : undefined;
    return rules === undefined ? {} : { custom_supplements: rules };
  },
  check: async (ctx, shift, _prev, changed) => {
    if (changed.has("job_id")) await requireLiveJob(ctx, shift.user_id, shift.job_id);
  },
  // queue_shift_added_notification and cancel_shift_added_notification_for_deleted_shift
  afterInsert: (ctx, shift) => queueShiftsAdded(ctx, [shift]),
  afterRemove: (ctx, shift) => cancelShiftsAdded(ctx, [shift]),
});

export const { insert, update, remove } = shifts;
/** The same writes for a known user, for the MCP server. */
export const shiftWrites = { insert: shifts.insertFor, update: shifts.updateFor, remove: shifts.removeFor };

/** Live shifts by date and start time. */
export const list = ownRowsQuery("user_shifts", () =>
  byKeys((s) => s.shift_date, (s) => s.start_time, (s) => s.id),
);

const MAX_BATCH = 200;

/**
 * A calendar import: each row goes through the same insert as `insert`, and the reply
 * has its result at the row's index. One rejected row rolls back the whole batch.
 */
export const insertMany = mutation({
  args: { expected_user_id: v.string(), payroll_revision: v.string(), rows: v.array(shifts.insertRow) },
  handler: async (ctx, { expected_user_id, payroll_revision, rows }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    if (rows.length > MAX_BATCH) reject("invalid", `At most ${MAX_BATCH} rows per call`);
    const results = [];
    const added: Doc<"user_shifts">[] = [];
    for (const row of rows as (Record<string, unknown> & { id: string })[]) {
      results.push(await shifts.insertFor(ctx, user.id, { row, payroll_revision }, async (_ctx, shift) => void added.push(shift)));
    }
    await queueShiftsAdded(ctx, added);
    return results;
  },
});

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** Whether pay reads the end on the next day: at or before the start, 24:00 excepted. */
const crossesMidnight = (start: string, end: string) => minutesOf(end) <= minutesOf(start);
/** Minutes from `start` to `time`, read as pay reads an end. */
const minutesAfter = (start: string, time: string) => minutesOf(time) - minutesOf(start) + (crossesMidnight(start, time) ? 24 * 60 : 0);
/** ShiftSchedule.storedEndTime: a midnight end after a later start stays on the shift's day. */
const storedEnd = (start: string, end: string) => (end === "00:00" && start !== "00:00" ? "24:00" : end);

/** The columns an edited occurrence can take from its pattern. */
const PATTERN_COLUMNS = ["job_id", "start_time", "end_time", "custom_pause_windows", "custom_supplements"] as const;

/** Whether `pattern` still puts a shift on `date`, as the app's schedule projects it. */
function hasOccurrence(pattern: Doc<"recurring_shifts">, date: string): boolean {
  if (pattern.deleted_at != null) return false;
  const draft = {
    start_time: pattern.start_time,
    end_time: pattern.end_time,
    repeat_interval_weeks: pattern.repeat_interval_weeks as RecurringDraft["repeat_interval_weeks"],
    selected_days: (pattern.selected_days ?? {}) as SelectedDays,
    end_condition: (pattern.end_condition ?? null) as EndCondition,
    exclusions: Array.isArray(pattern.exclusions) ? (pattern.exclusions as string[]) : [],
  };
  const month = { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
  return generateVirtualShiftsForMonth(month, draft).some((occurrence) => occurrence.date === date);
}

/**
 * Web only: saves an edited recurring occurrence as a stored shift and, in the same
 * transaction, excludes its date from the pattern and drops the date's note. A retry with the
 * same row id finds the shift and changes nothing. An occurrence that is gone (excluded or
 * converted on another device, its pattern deleted, or not the viewer's) throws
 * "occurrence_gone" and writes nothing. With `note_from_pattern` the shift takes the date's
 * note as the pattern holds it now instead of `row.note`, so a note edited elsewhere survives.
 * `from_pattern` names the columns the edit left alone; the shift takes those from the pattern
 * as it is now, so a time changed on another device meanwhile survives too. Its breaks and
 * supplements are the ones set for that date alone, which would otherwise be lost with the date. A merged range that
 * crosses midnight where the sent one doesn't, or the other way round, throws "conflict".
 * `end_now` says `row.end_time` is now, for ending a running occurrence: an occurrence the
 * pattern no longer has running then throws "occurrence_gone".
 */
export const replaceOccurrence = mutation({
  args: {
    expected_user_id: v.string(),
    payroll_revision: v.string(),
    recurring_id: v.string(),
    date: v.string(),
    row: shifts.insertRow,
    note_from_pattern: v.optional(v.boolean()),
    from_pattern: v.optional(v.array(v.union(...PATTERN_COLUMNS.map((column) => v.literal(column))))),
    end_now: v.optional(v.boolean()),
  },
  handler: async (ctx, { expected_user_id, payroll_revision, recurring_id, date, row, note_from_pattern, from_pattern = [], end_now }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    if (!isValidISODate(date)) reject("invalid", "date must be YYYY-MM-DD");
    const sent = row as Record<string, unknown> & { id: string };
    // A retry of a conversion that saved finds its shift, and its date already excluded.
    const retried = await ctx.db
      .query("user_shifts")
      .withIndex("by_uuid", (q) => q.eq("id", sent.id))
      .unique();
    if (retried !== null) return await shifts.insertFor(ctx, user.id, { row: sent, payroll_revision });

    const pattern = await ctx.db
      .query("recurring_shifts")
      .withIndex("by_uuid", (q) => q.eq("id", recurring_id))
      .unique();
    if (pattern === null || pattern.user_id !== user.id || !hasOccurrence(pattern, date)) {
      reject("occurrence_gone", "The occurrence is no longer on the pattern");
    }
    if (end_now) {
      const start = cleanTime(pattern.start_time);
      if (minutesAfter(start, cleanTime(sent.end_time as string)) >= minutesAfter(start, cleanTime(pattern.end_time))) {
        reject("occurrence_gone", "The occurrence no longer runs at that time");
      }
    }
    const notes = pattern.date_specific_notes as Record<string, unknown> | null | undefined;
    const notesByDate = notes && typeof notes === "object" ? notes : {};
    let shift = sent;
    if (note_from_pattern) {
      const { note: _stale, ...rest } = sent;
      const current = notesByDate[date];
      const note = typeof current === "string" ? current.trim() : "";
      shift = note ? { ...rest, note } : rest;
    }
    if (from_pattern.some((column) => column === "job_id" || column === "start_time" || column === "end_time")) {
      const start = from_pattern.includes("start_time") ? cleanTime(pattern.start_time) : cleanTime(shift.start_time as string);
      const end = storedEnd(start, from_pattern.includes("end_time") ? cleanTime(pattern.end_time) : cleanTime(shift.end_time as string));
      const sentStart = cleanTime(sent.start_time as string);
      // One time from the edit and the other from a pattern moved meanwhile can wrap past
      // midnight where the sent shift didn't, or stop wrapping: a shift nobody entered.
      if (crossesMidnight(start, end) !== crossesMidnight(sentStart, storedEnd(sentStart, cleanTime(sent.end_time as string)))) {
        reject("conflict", "The pattern's times changed and no longer fit the edit");
      }
      shift = {
        ...shift,
        ...(from_pattern.includes("job_id") ? { job_id: pattern.job_id } : {}),
        start_time: start,
        end_time: end,
      };
    }
    for (const [column, dated] of [
      ["custom_pause_windows", pattern.date_specific_pause_windows],
      ["custom_supplements", pattern.date_specific_supplements],
    ] as const) {
      if (!from_pattern.includes(column)) continue;
      const { [column]: _stale, ...rest } = shift;
      const own = (dated as Record<string, unknown> | null | undefined)?.[date];
      shift = (own == null ? rest : { ...rest, [column]: own }) as typeof sent;
    }
    const saved = await shifts.insertFor(ctx, user.id, { row: shift, payroll_revision });

    const exclusions: unknown[] = Array.isArray(pattern.exclusions) ? pattern.exclusions : [];
    const set: Record<string, unknown> = { exclusions: [...exclusions, date].sort() };
    if (date in notesByDate) {
      const { [date]: _dropped, ...rest } = notesByDate;
      set.date_specific_notes = rest;
    }
    await recurringWrites.update(ctx, user.id, { id: recurring_id, expected_revision: pattern.revision, set, payroll_revision });
    return saved;
  },
});
