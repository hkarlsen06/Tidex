import type { MessageKey } from "@/i18n";
import { addDays } from "@payroll";
import { newId } from "@/data/ids";
import { type EndCondition, type SelectedDays, toggleAnchor } from "@/features/shifts/projection";
import { storedEndTime } from "@/features/shifts/time";
import { DEFAULT_REMINDER_ANCHOR, normalizeReminderMinutes } from "@/features/shifts/reminders";
import type { Hhmm } from "@/features/shifts/timeInput";

/** AddShiftMode.displayOrder. */
export const MODES = ["single", "events", "recurring"] as const;
export type AddMode = (typeof MODES)[number];

export type EventForm = {
  note: string;
  allDay: boolean;
  /** A timed event's day. */
  date: string;
  /** An all-day event's first and last day. */
  startDate: string;
  endDate: string;
  /** Minutes before, longest lead first. */
  reminders: number[];
  /** The time of day all-day reminders fire. */
  anchorTime: string | null;
};

/** Everything the Add form holds, which is also what the saved draft stores. Times are shared by the three modes, as on iOS. */
export type AddDraft = {
  mode: AddMode;
  start: Hhmm | null;
  end: Hhmm | null;
  /** The job the person picked; the default job stands in until they do. */
  jobId: string | null;
  /** Single mode: the chosen days, sorted. They stay chosen across months. */
  dates: string[];
  /** Recurring mode: one anchor date per weekday. */
  days: SelectedDays;
  interval: number;
  endCondition: EndCondition;
  event: EventForm;
  /**
   * The ids a submit gave its rows, keyed by what each row holds. They are stored before the
   * first write, so a resubmit after a reload or a failure sends the same ids and the server
   * answers "exists" for the rows that already saved.
   */
  rowIds?: Record<string, string>;
};

export const DEFAULT_INTERVAL = 1;

export const emptyEvent = (today: string): EventForm => ({
  note: "",
  allDay: false,
  date: today,
  startDate: today,
  endDate: today,
  reminders: [],
  anchorTime: null,
});

export const emptyDraft = (today: string): AddDraft => ({
  mode: "single",
  start: null,
  end: null,
  jobId: null,
  dates: [],
  days: {},
  interval: DEFAULT_INTERVAL,
  endCondition: null,
  event: emptyEvent(today),
});

/** The Add form: the draft plus what only the open screen needs. */
export type FormState = {
  draft: AddDraft;
  /** The first tap of an all-day range; the next tap closes it. */
  rangeAnchor: string;
  /** Whether the event calendar changed since Events was opened, which decides what Single takes back. */
  eventCalendarEdited: boolean;
};

export const initialState = (draft: AddDraft): FormState => ({
  draft,
  rangeAnchor: draft.event.allDay ? draft.event.startDate : draft.event.date,
  eventCalendarEdited: false,
});

export type FormAction =
  | { type: "mode"; mode: AddMode }
  | { type: "times"; start: Hhmm | null; end: Hhmm | null }
  | { type: "job"; jobId: string }
  | { type: "dates"; dates: Iterable<string> }
  | { type: "toggleDate"; date: string }
  | { type: "toggleAnchor"; date: string }
  | { type: "removeAnchor"; key: keyof SelectedDays }
  | { type: "interval"; interval: number }
  | { type: "endCondition"; endCondition: EndCondition }
  | { type: "note"; note: string }
  | { type: "allDay"; allDay: boolean }
  | { type: "eventDay"; date: string }
  | { type: "reminders"; minutes: number[]; anchorTime: string | null }
  | { type: "preselect"; date: string }
  | { type: "rowIds"; rowIds: Record<string, string> }
  | { type: "clear"; today: string };

const sortedDates = (dates: Iterable<string>) => [...new Set(dates)].sort();

/** The days an all-day event covers, first to last. */
export function eventDays(event: Pick<EventForm, "allDay" | "date" | "startDate" | "endDate">): string[] {
  if (!event.allDay) return [event.date];
  const first = event.startDate <= event.endDate ? event.startDate : event.endDate;
  const last = event.startDate <= event.endDate ? event.endDate : event.startDate;
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

function allDayToggled(state: FormState, allDay: boolean): FormState {
  const { draft } = state;
  const event: EventForm = { ...draft.event, allDay };
  let rangeAnchor: string;
  if (allDay) {
    event.startDate = event.date;
    event.endDate = event.date;
    rangeAnchor = event.startDate;
    if (event.reminders.length > 0 && event.anchorTime === null) event.anchorTime = DEFAULT_REMINDER_ANCHOR;
  } else {
    event.date = event.startDate;
    event.endDate = event.startDate;
    event.anchorTime = null;
    rangeAnchor = event.date;
  }
  // Switching to all-day drops the times, which an all-day event does not have.
  return {
    ...state,
    draft: { ...draft, event, ...(allDay ? { start: null, end: null } : {}) },
    rangeAnchor,
    eventCalendarEdited: true,
  };
}

/** AddShiftViewModel.toggleEventCalendarDate: a timed event takes the day, an all-day one grows a range from its first tap. */
function eventDayTapped(state: FormState, date: string): FormState {
  const { event } = state.draft;
  let next: EventForm;
  let rangeAnchor = state.rangeAnchor;
  if (!event.allDay) {
    next = { ...event, date, startDate: date, endDate: date };
    rangeAnchor = date;
  } else {
    const first = event.startDate <= event.endDate ? event.startDate : event.endDate;
    const last = event.startDate <= event.endDate ? event.endDate : event.startDate;
    if (first < last && date >= first && date <= last && date !== state.rangeAnchor) {
      next = { ...event, startDate: date, endDate: date };
      rangeAnchor = date;
    } else if (date >= state.rangeAnchor) next = { ...event, startDate: state.rangeAnchor, endDate: date };
    else next = { ...event, startDate: date, endDate: state.rangeAnchor };
  }
  return { ...state, draft: { ...state.draft, event: next }, rangeAnchor, eventCalendarEdited: true };
}

/** What switching mode carries over: Single's earliest day to Events, and Events' days back to Single. */
function modeChanged(state: FormState, mode: AddMode): FormState {
  const { draft } = state;
  if (draft.mode === mode) return state;
  let next: AddDraft = { ...draft, mode };
  let { rangeAnchor } = state;
  if (draft.mode === "single" && mode === "events" && draft.dates.length > 0) {
    const earliest = draft.dates[0]!;
    next = {
      ...next,
      event: { ...draft.event, date: earliest, ...(draft.event.allDay ? { startDate: earliest, endDate: earliest } : {}) },
    };
    rangeAnchor = earliest;
  }
  if (draft.mode === "events" && mode === "single" && (state.eventCalendarEdited || draft.dates.length === 0)) {
    next = { ...next, dates: eventDays(draft.event) };
  }
  if (mode === "events") next = { ...next, days: {} };
  return { ...state, draft: next, rangeAnchor, eventCalendarEdited: false };
}

export function formReducer(state: FormState, action: FormAction): FormState {
  const { draft } = state;
  const patch = (changes: Partial<AddDraft>): FormState => ({ ...state, draft: { ...draft, ...changes } });
  switch (action.type) {
    case "mode":
      return modeChanged(state, action.mode);
    case "times":
      return patch({ start: action.start, end: action.end });
    case "job":
      return patch({ jobId: action.jobId });
    case "dates":
      return patch({ dates: sortedDates(action.dates) });
    case "toggleDate":
      return patch({ dates: sortedDates(draft.dates.includes(action.date) ? draft.dates.filter((d) => d !== action.date) : [...draft.dates, action.date]) });
    case "toggleAnchor":
      return patch({ days: toggleAnchor(draft.days, action.date, false) });
    case "removeAnchor": {
      const days = { ...draft.days };
      delete days[action.key];
      return patch({ days });
    }
    case "interval":
      return patch({ interval: action.interval });
    case "endCondition":
      return patch({ endCondition: action.endCondition });
    case "note":
      return patch({ event: { ...draft.event, note: action.note } });
    case "allDay":
      return draft.event.allDay === action.allDay ? state : allDayToggled(state, action.allDay);
    case "eventDay":
      return eventDayTapped(state, action.date);
    case "reminders": {
      const reminders = normalizeReminderMinutes(action.minutes);
      const anchorTime = draft.event.allDay && reminders.length > 0 ? (action.anchorTime ?? DEFAULT_REMINDER_ANCHOR) : reminders.length === 0 ? null : action.anchorTime;
      return patch({ event: { ...draft.event, reminders, anchorTime } });
    }
    case "preselect":
      return { ...state, draft: { ...draft, mode: "single", dates: [action.date] } };
    case "rowIds":
      return patch({ rowIds: action.rowIds });
    case "clear":
      return { ...state, draft: { ...emptyDraft(action.today), mode: draft.mode, jobId: draft.jobId }, rangeAnchor: action.today, eventCalendarEdited: false };
  }
}

/**
 * An id for each row a submit sends: the one an earlier try of this draft gave a row with the
 * same content, else a new one. `rowIds` holds just these rows' ids, to store before writing.
 */
export function idsForRows(draft: AddDraft, rows: readonly object[]): { ids: string[]; rowIds: Record<string, string> } {
  const rowIds: Record<string, string> = {};
  const ids = rows.map((row) => {
    const key = JSON.stringify(row);
    return (rowIds[key] = rowIds[key] ?? draft.rowIds?.[key] ?? newId());
  });
  return { ids, rowIds };
}

/** Whether the form holds anything the "Clear inputs" button would throw away. */
export function hasContent(draft: AddDraft, today: string): boolean {
  const times = draft.start !== null || draft.end !== null;
  switch (draft.mode) {
    case "single":
      return draft.dates.length > 0 || times;
    case "recurring":
      return Object.keys(draft.days).length > 0 || times;
    case "events": {
      const e = draft.event;
      return e.note.trim() !== "" || times || e.date !== today || e.startDate !== today || e.endDate !== today || e.allDay || e.reminders.length > 0 || e.anchorTime !== null;
    }
  }
}

// MARK: submit blockers

export type BlockerKey = Extract<MessageKey, `addShift.submitRequirements.${string}`>;

export type BlockerContext = {
  activeJobCount: number;
  /** The job the shift would go to, null when there is none. */
  jobId: string | null;
};

/** A timed event ends later the same day, in the form shifts store their end. */
export const eventEndsLater = (d: AddDraft) => d.start !== null && d.end !== null && storedEndTime(d.end, d.start) > d.start;
const missingTimes = (d: AddDraft) => d.start === null || d.end === null;

type Rule = { modes: readonly AddMode[]; key: BlockerKey; fails: (draft: AddDraft, context: BlockerContext) => boolean };

/** AddShiftViewModel.submitBlockers as a table: every rule that fails for the mode, in the order the alert lists them. */
const RULES: readonly Rule[] = [
  { modes: ["single", "recurring"], key: "addShift.submitRequirements.addJobFirst", fails: (_, c) => c.activeJobCount === 0 },
  { modes: ["single", "recurring"], key: "addShift.submitRequirements.selectJob", fails: (_, c) => c.activeJobCount > 0 && c.jobId === null },
  { modes: ["single"], key: "addShift.submitRequirements.selectDate", fails: (d) => d.dates.length === 0 },
  { modes: ["recurring"], key: "addShift.submitRequirements.selectRecurringDay", fails: (d) => Object.keys(d.days).length === 0 },
  { modes: ["single", "recurring"], key: "addShift.submitRequirements.setTimes", fails: missingTimes },
  { modes: ["events"], key: "addShift.submitRequirements.validEventRange", fails: (d) => d.event.allDay && d.event.endDate < d.event.startDate },
  { modes: ["events"], key: "addShift.submitRequirements.eventSameDay", fails: (d) => !d.event.allDay && !missingTimes(d) && !eventEndsLater(d) },
  { modes: ["events"], key: "addShift.submitRequirements.setTimes", fails: (d) => !d.event.allDay && missingTimes(d) },
  { modes: ["events"], key: "addShift.submitRequirements.eventNote", fails: (d) => d.event.note.trim() === "" },
];

export const submitBlockers = (draft: AddDraft, context: BlockerContext): BlockerKey[] =>
  RULES.filter((rule) => rule.modes.includes(draft.mode) && rule.fails(draft, context)).map((rule) => rule.key);

/** The job a shift goes to: the one picked if it is still active, else the default, else the first. */
export function effectiveJobId(jobs: readonly { id: string; is_default: boolean }[], picked: string | null): string | null {
  if (picked !== null && jobs.some((job) => job.id === picked)) return picked;
  return jobs.find((job) => job.is_default)?.id ?? jobs[0]?.id ?? null;
}
