// Port of Features/Settings/Pay/Models/WageChangePlanner.swift. This decides which snapshot
// prices which shift after a pay change, so it follows the Swift line by line.
import type { WageSnapshotRow } from "@/data/reads";
import { firstWindowPaidOnOrAfter, type PayoutSchedule, type PayWindow } from "./schedule";
import { copySettings, hasSameSettings, sectionsDiffering, settingsFromRow, sharesSettings, snapshotOn } from "./settings";
import type { SnapshotSection, SnapshotSettings } from "./types";

/** The planner needs only these columns, so tests can pass plain objects. */
export type PlannerSnapshot = Pick<WageSnapshotRow, "id" | "from_date"> & Partial<WageSnapshotRow> & Pick<WageSnapshotRow, "hourly_wage" | "supplements">;

export type WageChangeTarget = { kind: "startingOn"; date: string } | { kind: "correcting"; snapshotId: string };

export type WageSnapshotWrite = { kind: "create"; settings: SnapshotSettings } | { kind: "update"; id: string; settings: SnapshotSettings };

export class WageChangePlanError extends Error {
  constructor(readonly code: "entryNotFound" | "dateTaken") {
    super(code);
  }
}

const fromRow = (row: PlannerSnapshot) => settingsFromRow(row as WageSnapshotRow);

/** Every write one save makes, in order. Throws WageChangePlanError. */
export function planWrites(target: WageChangeTarget, settings: SnapshotSettings, snapshots: PlannerSnapshot[]): WageSnapshotWrite[] {
  return target.kind === "startingOn"
    ? changeStartingOn(target.date, settings, snapshots)
    : correction(target.snapshotId, settings, snapshots);
}

function changeStartingOn(date: string, settings: SnapshotSettings, snapshots: PlannerSnapshot[]): WageSnapshotWrite[] {
  const base = snapshotOn(date, snapshots);
  if (base === null) return [{ kind: "create", settings: { ...settings, fromDate: date } }];

  const original = fromRow(base);
  const edited = sectionsDiffering(settings, original);
  if (edited.length === 0) return [];

  let entry = original;
  for (const section of edited) entry = copySettings(entry, section, settings);
  const write: WageSnapshotWrite =
    base.from_date === date ? { kind: "update", id: base.id, settings: entry } : { kind: "create", settings: { ...entry, fromDate: date } };
  return [
    write,
    ...carryForward(
      edited,
      original,
      settings,
      date,
      snapshots.filter((s) => s.id !== base.id),
    ),
  ];
}

function correction(id: string, settings: SnapshotSettings, snapshots: PlannerSnapshot[]): WageSnapshotWrite[] {
  const entry = snapshots.find((s) => s.id === id);
  if (entry === undefined) throw new WageChangePlanError("entryNotFound");

  const original = fromRow(entry);
  const isBaseline = entry.from_date == null;
  const startDate = isBaseline ? null : (settings.fromDate ?? entry.from_date ?? null);
  const isMoved = startDate !== (entry.from_date ?? null);
  if (isMoved && snapshots.some((s) => s.id !== id && (s.from_date ?? null) === startDate)) {
    throw new WageChangePlanError("dateTaken");
  }

  const edited = sectionsDiffering(settings, original);
  if (edited.length === 0 && !isMoved) return [];

  let corrected = original;
  for (const section of edited) corrected = copySettings(corrected, section, settings);
  corrected = { ...corrected, fromDate: startDate };
  return [
    { kind: "update", id, settings: corrected },
    ...carryForward(
      edited,
      original,
      settings,
      startDate,
      snapshots.filter((s) => s.id !== id),
    ),
  ];
}

/** Later snapshots take the edit for each section they still had the old value in, until one changed it on purpose. */
function carryForward(
  sections: SnapshotSection[],
  oldSettings: SnapshotSettings,
  newSettings: SnapshotSettings,
  afterDate: string | null,
  others: PlannerSnapshot[],
): WageSnapshotWrite[] {
  const later = others
    .filter((s) => s.from_date != null && (afterDate === null || s.from_date > afterDate))
    .sort((a, b) => (a.from_date ?? "").localeCompare(b.from_date ?? ""));
  let carrying = [...sections];
  const writes: WageSnapshotWrite[] = [];
  for (const snapshot of later) {
    let input = fromRow(snapshot);
    carrying = carrying.filter((section) => sharesSettings(input, oldSettings, section));
    if (carrying.length === 0) break;
    for (const section of carrying) input = copySettings(input, section, newSettings);
    writes.push({ kind: "update", id: snapshot.id, settings: input });
  }
  return writes;
}

/** A later entry with its own tax that starts before the first payout a tax change from `date` affects. */
export type TaxOverride = { start: string; payout: PayWindow };

export function laterTaxOverride(
  settings: SnapshotSettings,
  date: string,
  schedule: PayoutSchedule,
  snapshots: PlannerSnapshot[],
): TaxOverride | null {
  const payout = firstWindowPaidOnOrAfter(schedule, date);
  const replacedRow = snapshotOn(date, snapshots);
  const replaced = replacedRow === null ? null : fromRow(replacedRow);
  const later = snapshots
    .filter((s) => s.from_date != null && s.from_date > date && s.from_date <= payout.payoutDate)
    .sort((a, b) => (a.from_date ?? "").localeCompare(b.from_date ?? ""));
  const isCarried = later.every((entry) => replaced !== null && hasSameSettings(fromRow(entry), replaced, "tax"));
  const last = later.at(-1);
  if (isCarried || last === undefined || last.from_date == null) return null;
  if (hasSameSettings(fromRow(last), settings, "tax")) return null;
  return { start: last.from_date, payout };
}

/** The snapshot's settings after applying `writes`, for previews and tests. */
export function applyWrites<S extends PlannerSnapshot>(
  writes: WageSnapshotWrite[],
  snapshots: S[],
  toRow: (id: string, settings: SnapshotSettings) => S,
): S[] {
  const result = [...snapshots];
  for (const write of writes) {
    if (write.kind === "create") {
      result.push(toRow(`created-${result.length}`, write.settings));
    } else {
      const index = result.findIndex((s) => s.id === write.id);
      if (index !== -1) result[index] = toRow(write.id, write.settings);
    }
  }
  return result;
}
