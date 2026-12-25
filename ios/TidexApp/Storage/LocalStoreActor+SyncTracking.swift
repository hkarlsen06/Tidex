import Foundation
import SwiftData

// MARK: - Sync Merge Support

/// A server snapshot that can list the fields that differ from another snapshot.
internal protocol SyncFieldSnapshot {
  associatedtype Field: Hashable

  func changedFields(from other: Self) -> Set<Field>
  func encoded() -> Data
}

/// Sync metadata shared by the local models that the sync coordinator pushes.
internal protocol SyncPushTrackedModel: AnyObject {
  associatedtype Snapshot: SyncFieldSnapshot

  var localUpdatedAt: Date { get set }
  var syncStatus: SyncStatus { get set }
  var dirtyFieldKeys: Set<Snapshot.Field> { get set }
  var serverUpdatedAt: Date { get set }
  var serverRevision: Int64 { get set }
  var lastSyncedSnapshot: Data { get set }
  var conflictServerSnapshot: Data? { get set }

  /// The row's current local values in server snapshot form.
  var localValuesSnapshot: Snapshot { get }
}

/// Local row state captured when a push request is built.
/// Every local edit or delete updates `localUpdatedAt` or `syncStatus`, so a mismatch after the
/// request returns means the row changed while the push was in flight.
internal struct SyncPushBaseline: Equatable, Sendable {
  internal let localUpdatedAt: Date
  internal let syncStatus: SyncStatus

  internal init(_ row: some SyncPushTrackedModel) {
    localUpdatedAt = row.localUpdatedAt
    syncStatus = row.syncStatus
  }
}

internal enum SyncMerge {
  /// Returns the dirty local fields to keep when a newer server row arrives for a dirty row.
  /// Matching values acknowledge a pending write. Differing dirty fields still need pushing.
  /// A server timestamp can belong to an earlier local edit whose response was lost, so it
  /// cannot establish that the server value is newer than an unacknowledged local edit.
  internal static func fieldsToKeepLocally<Row: SyncPushTrackedModel>(
    _ row: Row,
    server: Row.Snapshot
  ) -> Set<Row.Snapshot.Field> {
    row.dirtyFieldKeys.intersection(
      row.localValuesSnapshot.changedFields(from: server))
  }

  /// Merges a list that this device and another both changed since `base`, the last server
  /// value this device saw: the server's list without the items removed here, then the items
  /// added here.
  /// Returns nil when the local list equals `base`. The column is dirty, so the user undid an
  /// edit that may already have reached the server, and the local list stands as it is.
  internal static func mergedList(
    local: [String], base: [String], server: [String]
  ) -> [String]? {
    let localItems = Set(local)
    let baseItems = Set(base)
    guard localItems != baseItems else { return nil }
    let serverItems = Set(server)
    let kept = server.filter { !baseItems.contains($0) || localItems.contains($0) }
    let added = local.filter { !baseItems.contains($0) && !serverItems.contains($0) }
    return kept + added
  }

  /// The same merge for a column with one entry per key. A key changed here keeps its local
  /// value or stays removed, and every other key takes the server's.
  internal static func mergedEntries<Value: Equatable>(
    local: [String: Value], base: [String: Value], server: [String: Value]
  ) -> [String: Value]? {
    guard local != base else { return nil }
    var merged = server
    for key in Set(local.keys).union(base.keys) where local[key] != base[key] {
      merged[key] = local[key]
    }
    return merged
  }
}

extension LocalStoreActor {
  /// Records a server revision without touching local values or dirty fields.
  /// The next push sends the local values against this revision.
  internal func adoptServerRevision(
    _ row: some SyncPushTrackedModel,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: Data
  ) {
    row.serverUpdatedAt = serverUpdatedAt
    row.serverRevision = serverRevision
    row.lastSyncedSnapshot = snapshot
    row.conflictServerSnapshot = nil
    if row.syncStatus == .conflict {
      row.syncStatus = .dirty
    }
  }

  /// Keeps an edit or delete made while a push was in flight.
  /// Returns `true` when the row changed after `baseline` was captured. In that case only the
  /// returned server revision is recorded, and the caller must not overwrite the row.
  internal func keepChangesMadeDuringPush<Row: SyncPushTrackedModel>(
    _ row: Row,
    baseline: SyncPushBaseline,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: Row.Snapshot
  ) -> Bool {
    guard SyncPushBaseline(row) != baseline else { return false }
    // A dirty field that now matches the server row was acknowledged by this push and not
    // edited again. Left dirty, it would later overwrite a newer edit from another device.
    let stillPending = SyncMerge.fieldsToKeepLocally(row, server: snapshot)
    adoptServerRevision(
      row,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot.encoded()
    )
    settleMergedDirtyFields(row, keepingLocal: stillPending)
    return true
  }

  /// Marks a row as conflicted with the server row it lost to, or with none when the server
  /// refused the write.
  /// A pending delete stays pending when the server row only changed, and the next sync sends
  /// the delete again. As a conflict the deleted row would show again, and keeping the local
  /// version would push it as an edit. A delete the server refused has no snapshot and becomes
  /// a conflict, because the server still has the row.
  internal func markConflict<Row: SyncPushTrackedModel>(_ row: Row, serverSnapshot: Row.Snapshot?) {
    if row.syncStatus == .pendingDelete, serverSnapshot != nil { return }
    row.syncStatus = .conflict
    row.conflictServerSnapshot = serverSnapshot?.encoded()
  }

  /// Drops the dirty fields a server merge settled and sets the status to match.
  /// A pending delete stays pending.
  internal func settleMergedDirtyFields<Row: SyncPushTrackedModel>(
    _ row: Row,
    keepingLocal keep: Set<Row.Snapshot.Field>
  ) {
    row.dirtyFieldKeys = row.dirtyFieldKeys.intersection(keep)
    row.conflictServerSnapshot = nil
    guard row.syncStatus != .pendingDelete else { return }
    row.syncStatus = row.dirtyFieldKeys.isEmpty ? .clean : .dirty
  }

  /// Records the server version whose values were just copied into `row`.
  internal func adoptServerValues(
    _ row: some SyncPushTrackedModel,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: Data
  ) {
    row.serverUpdatedAt = serverUpdatedAt
    row.serverRevision = serverRevision
    row.lastSyncedSnapshot = snapshot
    row.localUpdatedAt = Date()
  }

  internal func markClean(_ row: some SyncPushTrackedModel) {
    row.syncStatus = .clean
    row.dirtyFieldKeys = []
    row.conflictServerSnapshot = nil
  }

  /// Keeps the local side of a conflict. The next push sends the dirty fields against
  /// `serverRevision`.
  internal func queueLocalVersion(_ row: some SyncPushTrackedModel, serverRevision: Int64) {
    row.serverRevision = serverRevision
    row.syncStatus = .dirty
    row.conflictServerSnapshot = nil
  }

  /// Merges a repeating shift's per-date columns that this device and another both changed.
  /// Each date is its own edit, so a date changed elsewhere survives an edit to another date
  /// here. A column that ends up equal to the server's leaves `keep` and is no longer pending.
  internal func mergeDatesChangedOnBothSides(
    _ shift: LocalRecurringShift,
    serverRow: SyncRecurringShiftRow,
    keepingLocal keep: inout Set<RecurringShiftField>
  ) {
    guard let base = RecurringShiftServerSnapshot.decode(from: shift.lastSyncedSnapshot) else {
      return
    }
    if keep.contains(.exclusions) {
      let server = serverRow.exclusions ?? []
      let merged = SyncMerge.mergedList(
        local: shift.decodedExclusions, base: decodedColumn(base.exclusions) ?? [], server: server)
      settle(.exclusions, merged, server: server, keep: &keep) { shift.decodedExclusions = $0 }
    }
    if keep.contains(.dateSpecificPauseWindows) {
      let basePauses: DateSpecificPauseWindows? = decodedColumn(base.dateSpecificPauseWindows)
      let server = PauseWindowSupport.normalize(serverRow.date_specific_pause_windows) ?? [:]
      let merged = SyncMerge.mergedEntries(
        local: shift.decodedDateSpecificPauseWindows,
        base: PauseWindowSupport.normalize(basePauses) ?? [:], server: server)
      settle(.dateSpecificPauseWindows, merged, server: server, keep: &keep) {
        shift.decodedDateSpecificPauseWindows = $0
      }
    }
    if keep.contains(.dateSpecificSupplements) {
      let server = serverRow.date_specific_supplements ?? [:]
      let merged = SyncMerge.mergedEntries(
        local: shift.decodedDateSpecificSupplements,
        base: decodedColumn(base.dateSpecificSupplements) ?? [:], server: server)
      settle(.dateSpecificSupplements, merged, server: server, keep: &keep) {
        shift.decodedDateSpecificSupplements = $0
      }
    }
    if keep.contains(.dateSpecificNotes) {
      let baseNotes: [String: String]? = decodedColumn(base.dateSpecificNotes)
      let server = ShiftNoteSupport.normalizeDateSpecificNotes(serverRow.date_specific_notes) ?? [:]
      let merged = SyncMerge.mergedEntries(
        local: shift.decodedDateSpecificNotes,
        base: ShiftNoteSupport.normalizeDateSpecificNotes(baseNotes) ?? [:], server: server)
      settle(.dateSpecificNotes, merged, server: server, keep: &keep) {
        shift.decodedDateSpecificNotes = $0
      }
    }
  }

  /// Merges the goals per month that this device and another both changed. Each month is its own
  /// edit, so a goal set elsewhere for one month survives a goal set here for another.
  internal func mergeMonthlyGoalsChangedOnBothSides(
    _ settings: LocalUserSettings,
    serverRow: SyncUserSettingsRow,
    keepingLocal keep: inout Set<UserSettingsField>
  ) {
    guard keep.contains(.monthlyGoalsByMonth),
      let base = UserSettingsServerSnapshot.decode(from: settings.lastSyncedSnapshot)
    else {
      return
    }
    let server = serverRow.monthly_goals_by_month ?? [:]
    let merged = SyncMerge.mergedEntries(
      local: settings.monthlyGoalsByMonth, base: base.monthlyGoalsByMonth, server: server)
    settle(.monthlyGoalsByMonth, merged, server: server, keep: &keep) {
      settings.monthlyGoalsByMonth = $0
    }
  }
}

private func decodedColumn<Value: Decodable>(_ data: Data?) -> Value? {
  data.flatMap { try? kSyncJSONDecoder.decode(Value.self, from: $0) }
}

/// Stores a merged column, or takes `field` out of `keep` when the merge equals the server's.
private func settle<Field: Hashable, Value: Equatable>(
  _ field: Field, _ merged: Value?, server: Value, keep: inout Set<Field>, store: (Value) -> Void
) {
  guard let merged else { return }
  if merged == server { keep.remove(field) } else { store(merged) }
}

extension JobServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = JobField
}

extension UserShiftServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = UserShiftField
}

extension EventServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = EventField
}

extension RecurringShiftServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = RecurringShiftField
}

extension WageSnapshotServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = WageSnapshotField
}

extension UserSettingsServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = UserSettingsField
}

extension PayrollAdjustmentServerSnapshot: SyncFieldSnapshot {
  internal typealias Field = PayrollAdjustmentField
}

extension LocalJob: SyncPushTrackedModel {
  internal var localValuesSnapshot: JobServerSnapshot {
    JobServerSnapshot(
      name: name,
      color: color,
      currency: currency,
      isDefault: isDefault,
      sortOrder: sortOrder,
      payrollDay: payrollDay,
      halfTaxMonth: halfTaxMonth,
      payPeriod: PayPeriod.fromStorageJSON(payPeriodJSON),
      payPeriodHistory: .payPeriodHistory(fromStorageJSON: payPeriodHistoryJSON),
      paydayHistory: .paydayHistory(fromStorageJSON: paydayHistoryJSON),
      monthlyGoal: monthlyGoal,
      archivedAt: archivedAt,
      deletedAt: deletedAt,
      updatedAt: serverUpdatedAt,
      revision: serverRevision
    )
  }
}

extension LocalUserShift: SyncPushTrackedModel {
  internal var localValuesSnapshot: UserShiftServerSnapshot {
    UserShiftServerSnapshot(
      jobId: jobId,
      shiftDate: shiftDateString,
      startTime: startTime,
      endTime: endTime,
      note: note,
      customPauseWindows: customPauseWindows,
      customSupplements: customSupplements,
      updatedAt: serverUpdatedAt,
      revision: serverRevision,
      deletedAt: serverDeletedAt
    )
  }
}

extension LocalEvent: SyncPushTrackedModel {
  internal var localValuesSnapshot: EventServerSnapshot {
    EventServerSnapshot(
      startDate: startDateString,
      endDate: endDateString,
      isAllDay: isAllDay,
      startTime: startTime,
      endTime: endTime,
      note: note,
      notificationMinutesArray: LocalEvent.normalizedReminderMinutesOptional(
        notificationMinutesArray),
      notificationAnchorTime: notificationAnchorTime,
      updatedAt: serverUpdatedAt,
      revision: serverRevision,
      deletedAt: serverDeletedAt
    )
  }
}

extension LocalRecurringShift: SyncPushTrackedModel {
  internal var localValuesSnapshot: RecurringShiftServerSnapshot {
    RecurringShiftServerSnapshot(
      jobId: jobId,
      startTime: startTime,
      endTime: endTime,
      repeatIntervalWeeks: repeatIntervalWeeks,
      selectedDays: selectedDays,
      endCondition: endCondition,
      exclusions: exclusions,
      dateSpecificPauseWindows: dateSpecificPauseWindows,
      dateSpecificSupplements: dateSpecificSupplements,
      dateSpecificNotes: dateSpecificNotes,
      updatedAt: serverUpdatedAt,
      revision: serverRevision,
      deletedAt: serverDeletedAt
    )
  }
}

extension LocalWageSnapshot: SyncPushTrackedModel {
  internal var localValuesSnapshot: WageSnapshotServerSnapshot {
    WageSnapshotServerSnapshot(
      jobId: jobId,
      fromDate: fromDateString,
      hourlyWage: hourlyWage,
      wageLevel: wageLevel,
      tariffTypeId: tariffTypeId,
      supplements: supplements,
      overtime: overtime,
      taxEnabled: taxEnabled,
      taxPercentage: taxPercentage,
      breakEnabled: breakEnabled,
      breakMethod: breakMethod,
      breakThresholdHours: breakThresholdHours,
      breakDeductionMinutes: breakDeductionMinutes,
      breakOffsetMinutes: breakOffsetMinutes,
      wageAddition: wageAddition,
      updatedAt: serverUpdatedAt,
      revision: serverRevision,
      deletedAt: serverDeletedAt
    )
  }
}

extension LocalUserSettings: SyncPushTrackedModel {
  internal var localValuesSnapshot: UserSettingsServerSnapshot {
    UserSettingsServerSnapshot(
      monthlyGoal: monthlyGoal,
      monthlyGoalsByMonth: monthlyGoalsByMonth,
      defaultShiftsView: defaultShiftsView,
      profilePictureUrl: profilePictureUrl,
      payrollDay: payrollDay,
      theme: theme,
      calendarContentColorStyle: effectiveCalendarContentColorStyle,
      showDashboardClockButtons: effectiveShowDashboardClockButtons,
      halfTaxMonth: halfTaxMonth,
      currency: currency,
      defaultStartupTab: defaultStartupTab,
      lastActive: lastActive,
      updatedAt: serverUpdatedAt,
      revision: serverRevision
    )
  }
}

extension LocalPayrollAdjustment: SyncPushTrackedModel {
  internal var localValuesSnapshot: PayrollAdjustmentServerSnapshot {
    PayrollAdjustmentServerSnapshot(
      jobId: jobId,
      amount: amount,
      currency: currency,
      category: category,
      taxTreatment: taxTreatment,
      description: descriptionText,
      note: note,
      curatedNote: curatedNote,
      curatedDescription: curatedDescription,
      curatedLink: curatedLink,
      curatedLinkTitle: curatedLinkTitle,
      earnedFromDate: earnedFromDateString,
      earnedToDate: earnedToDateString,
      payoutDate: payoutDateString,
      updatedAt: serverUpdatedAt,
      revision: serverRevision,
      deletedAt: serverDeletedAt
    )
  }
}
