import { describe, expect, test } from "bun:test";
import { type AddDraft, effectiveJobId, emptyDraft, formReducer, type FormAction, hasContent, initialState, submitBlockers } from "./model";

const TODAY = "2026-12-04";
const run = (draft: AddDraft, ...actions: FormAction[]) => actions.reduce(formReducer, initialState(draft));
const ctx = { activeJobCount: 1, jobId: "job" };

describe("submit blockers", () => {
  test("single needs a day and both times, listed in the alert's order", () => {
    expect(submitBlockers(emptyDraft(TODAY), ctx)).toEqual(["addShift.submitRequirements.selectDate", "addShift.submitRequirements.setTimes"]);
    expect(submitBlockers({ ...emptyDraft(TODAY), dates: [TODAY], start: "08:00", end: "16:00" }, ctx)).toEqual([]);
  });

  test("without a job nothing else matters until one exists", () => {
    const draft = { ...emptyDraft(TODAY), dates: [TODAY], start: "08:00", end: "16:00" };
    expect(submitBlockers(draft, { activeJobCount: 0, jobId: null })).toEqual(["addShift.submitRequirements.addJobFirst"]);
    expect(submitBlockers(draft, { activeJobCount: 2, jobId: null })).toEqual(["addShift.submitRequirements.selectJob"]);
  });

  test("recurring needs an anchor day", () => {
    const draft = { ...emptyDraft(TODAY), mode: "recurring" as const, start: "08:00", end: "16:00" };
    expect(submitBlockers(draft, ctx)).toEqual(["addShift.submitRequirements.selectRecurringDay"]);
  });

  test("a timed event needs a note and an end later the same day, an all-day one only a note", () => {
    const base = { ...emptyDraft(TODAY), mode: "events" as const };
    expect(submitBlockers(base, ctx)).toEqual(["addShift.submitRequirements.setTimes", "addShift.submitRequirements.eventNote"]);
    const overnight = { ...base, start: "22:00", end: "06:00", event: { ...base.event, note: "Trip" } };
    expect(submitBlockers(overnight, ctx)).toEqual(["addShift.submitRequirements.eventSameDay"]);
    expect(submitBlockers({ ...overnight, end: "00:00" }, ctx)).toEqual([]);
    expect(submitBlockers({ ...base, event: { ...base.event, allDay: true, note: "Trip" } }, ctx)).toEqual([]);
  });
});

describe("the form", () => {
  test("tapping a day twice selects and unselects it, and the selection stays sorted across months", () => {
    const state = run(emptyDraft(TODAY), { type: "toggleDate", date: "2027-01-05" }, { type: "toggleDate", date: "2026-12-10" }, { type: "toggleDate", date: "2026-12-11" }, { type: "toggleDate", date: "2026-12-11" });
    expect(state.draft.dates).toEqual(["2026-12-10", "2027-01-05"]);
  });

  test("an all-day range runs from the anchor to the tap, and a tap inside it starts over there", () => {
    const start = run(emptyDraft(TODAY), { type: "mode", mode: "events" }, { type: "allDay", allDay: true });
    const range = formReducer(start, { type: "eventDay", date: "2026-12-08" });
    expect(range.draft.event).toMatchObject({ startDate: "2026-12-04", endDate: "2026-12-08" });
    const restarted = formReducer(range, { type: "eventDay", date: "2026-12-06" });
    expect(restarted.draft.event).toMatchObject({ startDate: "2026-12-06", endDate: "2026-12-06" });
    const backwards = formReducer(restarted, { type: "eventDay", date: "2026-12-02" });
    expect(backwards.draft.event).toMatchObject({ startDate: "2026-12-02", endDate: "2026-12-06" });
  });

  test("going all-day drops the times and keeps the reminders' time of day", () => {
    const state = run(
      { ...emptyDraft(TODAY), mode: "events", start: "09:00", end: "10:00" },
      { type: "reminders", minutes: [60, 60, -1], anchorTime: null },
      { type: "allDay", allDay: true },
    );
    expect(state.draft).toMatchObject({ start: null, end: null });
    expect(state.draft.event).toMatchObject({ reminders: [60], anchorTime: "09:00" });
    expect(formReducer(state, { type: "allDay", allDay: false }).draft.event.anchorTime).toBeNull();
  });

  test("single's earliest day goes to Events, and Events' days come back only when edited or empty", () => {
    const toEvents = run({ ...emptyDraft(TODAY), dates: ["2026-12-12", "2026-12-09"].sort() }, { type: "mode", mode: "events" });
    expect(toEvents.draft.event.date).toBe("2026-12-09");
    const edited = formReducer(toEvents, { type: "eventDay", date: "2026-12-15" });
    expect(formReducer(edited, { type: "mode", mode: "single" }).draft.dates).toEqual(["2026-12-15"]);
    expect(formReducer(toEvents, { type: "mode", mode: "single" }).draft.dates).toEqual(["2026-12-09", "2026-12-12"]);
  });

  test("clearing keeps the mode and the job and nothing else", () => {
    const filled = { ...emptyDraft(TODAY), mode: "recurring" as const, jobId: "job", days: { "1": "2026-12-07" }, start: "08:00", end: "16:00" };
    expect(hasContent(filled, TODAY)).toBe(true);
    const cleared = formReducer(initialState(filled), { type: "clear", today: TODAY }).draft;
    expect(cleared).toEqual({ ...emptyDraft(TODAY), mode: "recurring", jobId: "job" });
    expect(hasContent(cleared, TODAY)).toBe(false);
  });

  test("a job that is gone gives way to the default, then the first", () => {
    const jobs = [{ id: "a", is_default: false }, { id: "b", is_default: true }];
    expect(effectiveJobId(jobs, "a")).toBe("a");
    expect(effectiveJobId(jobs, "gone")).toBe("b");
    expect(effectiveJobId([jobs[0]!], null)).toBe("a");
    expect(effectiveJobId([], null)).toBeNull();
  });
});
