import Foundation

/// Where an edit from the pay editor lands.
enum WageChangeTarget: Equatable {
  /// New pay terms from an ISO date. Shifts before it keep their pay.
  case startingOn(String)
  /// A fix to one saved entry, which recalculates every shift it covers.
  case correcting(snapshotId: String)
}

enum WageSnapshotWrite: Equatable {
  case create(WageSnapshotEditorInput)
  case update(id: String, WageSnapshotEditorInput)
}

enum WageChangePlanError: Error, Equatable {
  case entryNotFound
  /// A corrected entry was moved onto the start date of another entry.
  case dateTaken
}

/// Turns one edit into the wage entry writes that store it.
///
/// Only the sections whose values differ from the entry being changed count as edited. Later
/// entries that still hold the old value of an edited section get the new value too, because
/// they copied it when they were created. The first later entry with a different value was a
/// deliberate change, so the walk for that section stops there.
enum WageChangePlanner {
  static func writes(
    for target: WageChangeTarget,
    settings: WageSnapshotEditorInput,
    in snapshots: [WageSnapshot]
  ) throws(WageChangePlanError) -> [WageSnapshotWrite] {
    switch target {
    case .startingOn(let date):
      return change(startingOn: date, settings: settings, in: snapshots)
    case .correcting(let id):
      return try correction(of: id, settings: settings, in: snapshots)
    }
  }

  private static func change(
    startingOn date: String, settings: WageSnapshotEditorInput, in snapshots: [WageSnapshot]
  ) -> [WageSnapshotWrite] {
    guard let base = SnapshotsService.snapshotForDate(date, from: snapshots) else {
      var created = settings
      created.fromDate = Date.fromISODateString(date)
      return [.create(created)]
    }

    let original = WageSnapshotEditorInput(from: base)
    let edited = settings.sectionsDiffering(from: original)
    guard !edited.isEmpty else { return [] }

    var entry = original
    for section in edited {
      entry.copySettings(in: section, from: settings)
    }
    let write: WageSnapshotWrite
    if base.from_date == date {
      write = .update(id: base.id, entry)
    } else {
      entry.fromDate = Date.fromISODateString(date)
      write = .create(entry)
    }
    return [write]
      + carryForward(
        edited, from: original, to: settings, after: date,
        in: snapshots.filter { $0.id != base.id })
  }

  private static func correction(
    of id: String, settings: WageSnapshotEditorInput, in snapshots: [WageSnapshot]
  ) throws(WageChangePlanError) -> [WageSnapshotWrite] {
    guard let entry = snapshots.first(where: { $0.id == id }) else {
      throw .entryNotFound
    }

    let original = WageSnapshotEditorInput(from: entry)
    let startDate = entry.isBaseline ? nil : settings.fromDate?.toISODateString() ?? entry.from_date
    let isMoved = startDate != entry.from_date
    if isMoved, snapshots.contains(where: { $0.id != id && $0.from_date == startDate }) {
      throw .dateTaken
    }

    let edited = settings.sectionsDiffering(from: original)
    guard !edited.isEmpty || isMoved else { return [] }

    var corrected = original
    for section in edited {
      corrected.copySettings(in: section, from: settings)
    }
    corrected.fromDate = startDate.flatMap { Date.fromISODateString($0) }
    return [.update(id: id, corrected)]
      + carryForward(
        edited, from: original, to: settings, after: startDate,
        in: snapshots.filter { $0.id != id })
  }

  /// `date` nil means the baseline, so every dated entry comes after it. `others` leaves out
  /// the entry the edit itself writes.
  private static func carryForward(
    _ sections: [WageSnapshotEditorSection],
    from old: WageSnapshotEditorInput,
    to new: WageSnapshotEditorInput,
    after date: String?,
    in others: [WageSnapshot]
  ) -> [WageSnapshotWrite] {
    let later =
      others
      .filter { snapshot in
        guard let from = snapshot.from_date else { return false }
        return date.map { from > $0 } ?? true
      }
      .sorted { ($0.from_date ?? "") < ($1.from_date ?? "") }

    var carrying = sections
    var writes: [WageSnapshotWrite] = []
    for snapshot in later {
      var input = WageSnapshotEditorInput(from: snapshot)
      carrying.removeAll { !input.hasSameSettings(as: old, in: $0) }
      guard !carrying.isEmpty else { break }
      for section in carrying {
        input.copySettings(in: section, from: new)
      }
      writes.append(.update(id: snapshot.id, input))
    }
    return writes
  }
}
