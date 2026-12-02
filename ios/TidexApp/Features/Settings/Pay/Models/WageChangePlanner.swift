import Foundation

enum WageChangeTarget: Equatable {
  case startingOn(String)
  case correcting(snapshotId: String)
}

enum WageSnapshotWrite: Equatable {
  case create(WageSnapshotEditorInput)
  case update(id: String, WageSnapshotEditorInput)
}

/// Everything one save in the pay editor writes.
struct PayChange {
  var snapshot: (target: WageChangeTarget, settings: WageSnapshotEditorInput)?
  var payday: PaydayTimeline?
  var payPeriod: PayPeriodChange?
}

enum WageChangePlanError: Error, Equatable {
  case entryNotFound
  case dateTaken
}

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

  /// A later entry with its own tax that starts by the first payout a tax change affects.
  struct TaxOverride: Equatable {
    let start: String
    let payout: PayWindow
  }

  /// A tax change from `date` is carried into later entries only while they match the entry
  /// it replaces, so the first later entry that keeps its own tax sets the payouts after it.
  static func laterTaxOverride(
    of settings: WageSnapshotEditorInput, startingOn date: String, schedule: PayoutSchedule,
    in snapshots: [WageSnapshot]
  ) -> TaxOverride? {
    guard let payout = schedule.firstWindow(paidOnOrAfter: date) else { return nil }
    let replaced = SnapshotsService.snapshotForDate(date, from: snapshots)
      .map { WageSnapshotEditorInput(from: $0) }
    let later =
      snapshots
      .filter { $0.from_date.map { $0 > date && $0 <= payout.payoutDate } ?? false }
      .sorted { ($0.from_date ?? "") < ($1.from_date ?? "") }
    let isCarried = later.allSatisfy { entry in
      replaced.map { WageSnapshotEditorInput(from: entry).hasSameSettings(as: $0, in: .tax) }
        ?? false
    }
    guard !isCarried, let last = later.last, let start = last.from_date,
      !WageSnapshotEditorInput(from: last).hasSameSettings(as: settings, in: .tax)
    else { return nil }
    return TaxOverride(start: start, payout: payout)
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
        edited, from: original, to: settings, afterEntryStarting: date,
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
        edited, from: original, to: settings, afterEntryStarting: startDate,
        in: snapshots.filter { $0.id != id })
  }

  private static func carryForward(
    _ sections: [WageSnapshotEditorSection],
    from old: WageSnapshotEditorInput,
    to new: WageSnapshotEditorInput,
    afterEntryStarting date: String?,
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
