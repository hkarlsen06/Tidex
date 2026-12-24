import { afterAll, beforeEach, expect, test } from "bun:test";
import { clearDraft, draftSaver, loadDraft, saveDraft } from "./draftStorage";
import { type AddDraft, emptyDraft, idsForRows } from "./model";

const TODAY = "2026-12-04";
const memory = new Map<string, string>();
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  },
};
beforeEach(() => memory.clear());
afterAll(() => delete (globalThis as { window?: unknown }).window);

const draft: AddDraft = { ...emptyDraft(TODAY), dates: ["2026-12-07", "2026-12-08"], start: "08:00", end: "16:00", jobId: "job" };
const rowsOf = (d: AddDraft) => d.dates.map((date) => ({ job_id: "job", shift_date: date, start_time: d.start, end_time: d.end }));

test("a submit cut short by a reload sends the same ids again, so saved days are not doubled", () => {
  const first = idsForRows(draft, rowsOf(draft));
  saveDraft("u1", { ...draft, rowIds: first.rowIds }, TODAY);
  const restored = loadDraft("u1", TODAY)!;
  expect(idsForRows(restored, rowsOf(restored)).ids).toEqual(first.ids);
});

test("a row changed after the reload gets a new id", () => {
  const first = idsForRows(draft, rowsOf(draft));
  const edited = { ...draft, rowIds: first.rowIds, end: "17:00" };
  const again = idsForRows(edited, rowsOf(edited)).ids;
  expect(again[0]).not.toBe(first.ids[0]);
  expect(new Set([...again, ...first.ids]).size).toBe(4);
});

test("saving and clearing another account's draft, as an admin impersonating does, keeps the admin's own", () => {
  saveDraft("admin", draft, TODAY);
  saveDraft("target", { ...draft, start: "10:00" }, TODAY);
  clearDraft("target");
  expect(loadDraft("admin", TODAY)).toEqual(draft);
  expect(loadDraft("target", TODAY)).toBeNull();
});

test("a picked job alone is kept, an untouched form is not", () => {
  saveDraft("u1", { ...emptyDraft(TODAY), jobId: "other" }, TODAY);
  expect(loadDraft("u1", TODAY)?.jobId).toBe("other");
  saveDraft("u1", emptyDraft(TODAY), TODAY);
  expect(loadDraft("u1", TODAY)).toBeNull();
});

test("a form closing after sign-out does not write its draft back", () => {
  const real = globalThis.localStorage;
  globalThis.localStorage = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
  try {
    memory.set("tidex.signedInUser", "clerk_1");
    const save = draftSaver("u1");
    save(draft, TODAY);
    expect(loadDraft("u1", TODAY)).toEqual(draft);
    memory.clear();
    save(draft, TODAY);
    expect(loadDraft("u1", TODAY)).toBeNull();
  } finally {
    globalThis.localStorage = real;
  }
});
