import Foundation
import SwiftData

/// Keeps every stored day value at the first instant of its day in the phone's time zone.
/// `StoredDay` says why. It changes only the instants: a row's sync status, unsent fields and
/// edit time stay as they are, so nothing is pushed because of it.
internal enum StoredDayAnchoring {
  /// Moves the store's day values to `zone` when they belong to another zone, and records `zone`
  /// as the anchor. Returns how many rows it changed.
  ///
  /// A failed save leaves the anchor as it was, and the next call tries again. The values it
  /// could not save start a day in `zone`, so they still read right against the old anchor.
  /// A store that cannot save is the stand-in for one that failed to open. It is left alone,
  /// because recording a zone for it would skip the real store's rows.
  @discardableResult
  internal static func settle(
    in context: ModelContext,
    zone: TimeZone = Date.localTimeZone,
    defaults: UserDefaults? = StoredDay.anchorDefaults()
  ) -> Int {
    let anchor: TimeZone? = StoredDay.anchor
    if let anchor, anchor.identifier == zone.identifier {
      return 0
    }
    guard context.container.configurations.allSatisfy(\.allowsSave) else {
      return 0
    }
    do {
      let changed: Int = try move(in: context, from: anchor, to: zone)
      StoredDay.setAnchor(zone, defaults: defaults)
      if changed > 0 {
        kLocalStoreLogger.info(
          "Moved \(changed) rows with stored days to \(zone.identifier, privacy: .public)")
      }
      return changed
    } catch {
      // No rollback: the store actor's context can hold other changes that are not saved yet.
      kLocalStoreLogger.error("Could not move stored days: \(error.localizedDescription)")
      return 0
    }
  }

  /// Rewrites each day value for `zone`. With an anchor every value reads in that zone. Without
  /// one, which is a store from before the anchor existed, `StoredDay.settled` decides.
  internal static func move(
    in context: ModelContext, from anchor: TimeZone?, to zone: TimeZone
  ) throws -> Int {
    let placement: Placement = Placement(anchor: anchor, zone: zone)
    var changed: Int = 0
    changed += try place(LocalUserShift.self, in: context, placement)
    changed += try place(LocalEvent.self, in: context, placement)
    changed += try place(LocalWageSnapshot.self, in: context, placement)
    changed += try place(LocalPayrollAdjustment.self, in: context, placement)
    changed += try place(LocalSharedShift.self, in: context, placement)
    if context.hasChanges {
      try context.save()
    }
    return changed
  }

  private static func place<Row: StoredDayRow>(
    _: Row.Type, in context: ModelContext, _ placement: Placement
  ) throws -> Int {
    var changed: Int = 0
    for row in try context.fetch(FetchDescriptor<Row>()) where row.placeStoredDays(placement) {
      changed += 1
    }
    return changed
  }

  fileprivate struct Placement {
    let anchor: TimeZone?
    let zone: TimeZone

    func place(_ stored: Date, syncedDay: @autoclosure () -> String?) -> Date {
      if let anchor {
        return StoredDay.moved(stored, from: anchor, to: zone)
      }
      return StoredDay.settled(stored, syncedDay: syncedDay(), in: zone)
    }
  }
}

// MARK: - The rows with stored days

/// A row with day values. `placeStoredDays` rewrites them and says whether any changed.
///
/// `syncedDay` is the date the server holds: a field without an unsent edit equals the row's last
/// synced copy, which holds the date as YYYY-MM-DD text. A row in conflict gets none, because its
/// fields may be either side's.
private protocol StoredDayRow: PersistentModel {
  func placeStoredDays(_ placement: StoredDayAnchoring.Placement) -> Bool
}

extension LocalUserShift: StoredDayRow {
  fileprivate func placeStoredDays(_ placement: StoredDayAnchoring.Placement) -> Bool {
    let placed: Date = placement.place(shiftDate, syncedDay: syncedShiftDate)
    guard placed != shiftDate else { return false }
    shiftDate = placed
    return true
  }

  private var syncedShiftDate: String? {
    guard syncStatus != .conflict, !dirtyFieldKeys.contains(.shiftDate) else { return nil }
    return UserShiftServerSnapshot.decode(from: lastSyncedSnapshot)?.shiftDate
  }
}

extension LocalEvent: StoredDayRow {
  fileprivate func placeStoredDays(_ placement: StoredDayAnchoring.Placement) -> Bool {
    let start: Date = placement.place(startDate, syncedDay: syncedDay(\.startDate, of: .startDate))
    let end: Date = placement.place(endDate, syncedDay: syncedDay(\.endDate, of: .endDate))
    guard start != startDate || end != endDate else { return false }
    startDate = start
    endDate = end
    return true
  }

  private func syncedDay(
    _ day: KeyPath<EventServerSnapshot, String>, of field: EventField
  ) -> String? {
    guard syncStatus != .conflict, !dirtyFieldKeys.contains(field) else { return nil }
    return EventServerSnapshot.decode(from: lastSyncedSnapshot)?[keyPath: day]
  }
}

extension LocalWageSnapshot: StoredDayRow {
  fileprivate func placeStoredDays(_ placement: StoredDayAnchoring.Placement) -> Bool {
    // The first pay rate of a job has no start date.
    guard let fromDate else { return false }
    let placed: Date = placement.place(fromDate, syncedDay: syncedFromDate)
    guard placed != fromDate else { return false }
    self.fromDate = placed
    return true
  }

  private var syncedFromDate: String? {
    guard syncStatus != .conflict, !dirtyFieldKeys.contains(.fromDate) else { return nil }
    return WageSnapshotServerSnapshot.decode(from: lastSyncedSnapshot)?.fromDate
  }
}

extension LocalPayrollAdjustment: StoredDayRow {
  fileprivate func placeStoredDays(_ placement: StoredDayAnchoring.Placement) -> Bool {
    let payout: Date = placement.place(
      payoutDate, syncedDay: syncedDay(of: .payoutDate) { $0.payoutDate })
    let earnedFrom: Date? = earnedFromDate.map {
      placement.place($0, syncedDay: syncedDay(of: .earnedFromDate) { $0.earnedFromDate })
    }
    let earnedTo: Date? = earnedToDate.map {
      placement.place($0, syncedDay: syncedDay(of: .earnedToDate) { $0.earnedToDate })
    }
    guard payout != payoutDate || earnedFrom != earnedFromDate || earnedTo != earnedToDate
    else { return false }
    payoutDate = payout
    earnedFromDate = earnedFrom
    earnedToDate = earnedTo
    return true
  }

  private func syncedDay(
    of field: PayrollAdjustmentField, _ day: (PayrollAdjustmentServerSnapshot) -> String?
  ) -> String? {
    guard syncStatus != .conflict, !dirtyFieldKeys.contains(field) else { return nil }
    return PayrollAdjustmentServerSnapshot.decode(from: lastSyncedSnapshot).flatMap(day)
  }
}

// A friend's cached shift has no synced copy to compare with. Its year and month columns were
// set from the date when it was cached and stay right.
extension LocalSharedShift: StoredDayRow {
  fileprivate func placeStoredDays(_ placement: StoredDayAnchoring.Placement) -> Bool {
    let placed: Date = placement.place(shiftDate, syncedDay: nil)
    guard placed != shiftDate else { return false }
    shiftDate = placed
    return true
  }
}

extension LocalStoreActor {
  /// Moves the stored day values to the phone's time zone when it changed. See `StoredDay`.
  @discardableResult
  internal func anchorStoredDays(zone: TimeZone = Date.localTimeZone) -> Int {
    StoredDayAnchoring.settle(in: modelContext, zone: zone)
  }
}
