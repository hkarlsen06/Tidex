// Port of WageSnapshotEditorSheet.settings. A save works out its settings over the job's snapshots
// as they are when the change is planned, not as they were when the editor opened.
import type { WageSnapshotRow } from "@/data/reads";
import { draftOver, draftSettings, type WageDraft } from "./draft";
import { snapshotOn } from "./settings";
import type { SnapshotSection, SnapshotSettings } from "./types";

export type WageEdit = {
  draft: WageDraft;
  date: string;
  /** The date the editor opened with. */
  openingDate: string;
  /** The entry being corrected, as the editor opened it, or null for a new change. */
  entry: WageSnapshotRow | null;
  /** The sections the save may write: those a new change is for, or all of them for a correction. */
  sections: ReadonlySet<SnapshotSection>;
};

/**
 * A correction writes the sections the person changed onto the entry as `rows` has it, and keeps
 * the entry's start unless they moved it. A new change starts from the entry in effect on its date
 * in `rows` and writes the sections it is for that the person changed.
 */
export function savedSettings(edit: WageEdit, rows: WageSnapshotRow[]): SnapshotSettings {
  const { draft, date, entry, sections } = edit;
  if (entry !== null) {
    const live = rows.find((s) => s.id === entry.id);
    const fromDate = entry.from_date == null ? null : date !== edit.openingDate ? date : (live?.from_date ?? date);
    return live === undefined ? draftSettings(draft, fromDate) : draftOver(draft, live, fromDate, sections);
  }
  const base = snapshotOn(date, rows);
  return base === null ? draftSettings(draft, date) : draftOver(draft, base, date, sections);
}
