// Port of Features/Settings/Pay/Models/WageChangePlanner.swift. This decides which snapshot
// prices which shift after a pay change, so it follows the Swift line by line.
import { carryForward, copySettings, hasSameSettings, sectionsDiffering, settingsFromRow, type SnapshotSection, type SnapshotSettings, snapshotOn } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import { firstWindowPaidOnOrAfter, type PayoutSchedule, type PayWindow } from "./schedule";

/** The planner needs only these columns, so tests can pass plain objects. */
export type PlannerSnapshot = Pick<WageSnapshotRow, "id" | "from_date"> & Partial<WageSnapshotRow> & Pick<WageSnapshotRow, "hourly_wage" | "supplements">;

export type WageChangeTarget = { kind: "startingOn"; date: string } | { kind: "correcting"; snapshotId: string };

export type WageSnapshotWrite = { kind: "create"; settings: SnapshotSettings } | { kind: "update"; id: string; settings: SnapshotSettings };

export class WageChangePlanError extends Error {
  constructor(readonly code: "entryNotFound" | "dateTaken") {
    super(code);
  }
}

/** The writes that carry the edited sections into the entries after `afterDate`. */
const carriedWrites = (edited: SnapshotSection[], original: SnapshotSettings, settings: SnapshotSettings, afterDate: string | null, others: PlannerSnapshot[]) =>
  carryForward(edited, original, settings, afterDate, others).map(
    ({ snapshot, settings: carried }): WageSnapshotWrite => ({ kind: "update", id: snapshot.id, settings: carried }),
  );

/** Every write one save makes, in order. Throws WageChangePlanError. */
export function planWrites(target: WageChangeTarget, settings: SnapshotSettings, snapshots: PlannerSnapshot[]): WageSnapshotWrite[] {
  return target.kind === "startingOn"
    ? changeStartingOn(target.date, settings, snapshots)
    : correction(target.snapshotId, settings, snapshots);
}

function changeStartingOn(date: string, settings: SnapshotSettings, snapshots: PlannerSnapshot[]): WageSnapshotWrite[] {
  const base = snapshotOn(date, snapshots);
  if (base === null) return [{ kind: "create", settings: { ...settings, fromDate: date } }];

  const original = settingsFromRow(base);
  const edited = sectionsDiffering(settings, original);
  if (edited.length === 0) return [];

  let entry = original;
  for (const section of edited) entry = copySettings(entry, section, settings);
  const write: WageSnapshotWrite =
    base.from_date === date ? { kind: "update", id: base.id, settings: entry } : { kind: "create", settings: { ...entry, fromDate: date } };
  return [
    write,
    ...carriedWrites(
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

  const original = settingsFromRow(entry);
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
    ...carriedWrites(
      edited,
      original,
      settings,
      startDate,
      snapshots.filter((s) => s.id !== id),
    ),
  ];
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
  const replaced = replacedRow === null ? null : settingsFromRow(replacedRow);
  const later = snapshots
    .filter((s) => s.from_date != null && s.from_date > date && s.from_date <= payout.payoutDate)
    .sort((a, b) => (a.from_date ?? "").localeCompare(b.from_date ?? ""));
  const isCarried = later.every((entry) => replaced !== null && hasSameSettings(settingsFromRow(entry), replaced, "tax"));
  const last = later.at(-1);
  if (isCarried || last === undefined || last.from_date == null) return null;
  if (hasSameSettings(settingsFromRow(last), settings, "tax")) return null;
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
