import Foundation
import SwiftData

extension LocalStoreActor {

  // MARK: - Push Operations for Jobs

  // swiftlint:disable:next function_parameter_count
  internal func markJobPushed(
    id: String,
    serverRow: SyncJobRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    archivedAt: Date?,
    deletedAt: Date?,
    snapshot: JobServerSnapshot,
    baseline: SyncPushBaseline
  ) {
    guard let existing = try? getJob(id: id) else { return }

    if keepChangesMadeDuringPush(
      existing,
      baseline: baseline,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot
    ) {
      return
    }

    apply(serverRow, archivedAt: archivedAt, deletedAt: deletedAt, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())
    markClean(existing)
  }

  internal func markJobClean(id: String) {
    guard let existing = try? getJob(id: id) else { return }

    markClean(existing)
  }

  internal func markJobDeleted(
    id: String,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    deletedAt: Date?
  ) {
    guard let existing = try? getJob(id: id) else { return }

    existing.deletedAt = deletedAt
    existing.isDefault = false
    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    markClean(existing)
  }

  internal func resolveJobConflictKeepServer(id: String, serverSnapshot: JobServerSnapshot) {
    guard let existing = try? getJob(id: id) else { return }

    existing.name = serverSnapshot.name
    existing.color = serverSnapshot.color
    existing.currency = serverSnapshot.currency
    existing.isDefault = serverSnapshot.isDefault
    existing.sortOrder = serverSnapshot.sortOrder
    existing.payrollDay = serverSnapshot.payrollDay
    existing.halfTaxMonth = serverSnapshot.halfTaxMonth
    existing.payPeriodJSON = serverSnapshot.payPeriod.storageJSON
    existing.payPeriodHistoryJSON = serverSnapshot.payPeriodHistory.payPeriodHistoryStorageJSON
    existing.paydayHistoryJSON = serverSnapshot.paydayHistory.paydayHistoryStorageJSON
    existing.monthlyGoal = serverSnapshot.monthlyGoal
    existing.archivedAt = serverSnapshot.archivedAt
    existing.deletedAt = serverSnapshot.deletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverSnapshot.updatedAt, serverRevision: serverSnapshot.revision,
      snapshot: serverSnapshot.encoded())
    markClean(existing)
  }

  internal func resolveJobConflictKeepLocal(id: String, serverRevision: Int64) {
    guard let existing = try? getJob(id: id) else { return }

    queueLocalVersion(existing, serverRevision: serverRevision)
  }

  // MARK: - Push Operations for User Shifts

  internal func markShiftPushed(  // swiftlint:disable:this function_parameter_count
    id: String,
    serverRow: SyncShiftRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: UserShiftServerSnapshot,
    baseline: SyncPushBaseline
  ) {
    guard let existing = try? getUserShift(id: id) else { return }

    if keepChangesMadeDuringPush(
      existing,
      baseline: baseline,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot
    ) {
      return
    }

    apply(serverRow, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())
    markClean(existing)
  }

  internal func markShiftClean(id: String) {
    guard let existing = try? getUserShift(id: id) else { return }

    markClean(existing)
  }

  internal func markShiftDeleted(
    id: String,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?
  ) {
    guard let existing = try? getUserShift(id: id) else { return }

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    markClean(existing)
  }

  internal func resolveShiftConflictKeepServer(id: String, serverSnapshot: UserShiftServerSnapshot)
  {
    guard let existing = try? getUserShift(id: id) else { return }

    let dateFormatter = isoDateFormatter

    existing.jobId = serverSnapshot.jobId
    existing.shiftDate = dateFormatter.date(from: serverSnapshot.shiftDate) ?? existing.shiftDate
    existing.startTime = serverSnapshot.startTime
    existing.endTime = serverSnapshot.endTime
    existing.note = serverSnapshot.note
    existing.customPauseWindows = serverSnapshot.customPauseWindows
    existing.customSupplements = serverSnapshot.customSupplements
    existing.serverDeletedAt = serverSnapshot.deletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverSnapshot.updatedAt, serverRevision: serverSnapshot.revision,
      snapshot: serverSnapshot.encoded())
    markClean(existing)
  }

  internal func resolveShiftConflictKeepLocal(id: String, serverRevision: Int64) {
    guard let existing = try? getUserShift(id: id) else { return }

    queueLocalVersion(existing, serverRevision: serverRevision)
  }

  // MARK: - Push Operations for Events

  // swiftlint:disable:next function_parameter_count
  internal func markEventPushed(
    id: String,
    serverRow: SyncEventRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: EventServerSnapshot,
    baseline: SyncPushBaseline
  ) {
    guard let existing = try? getEvent(id: id) else { return }

    if keepChangesMadeDuringPush(
      existing,
      baseline: baseline,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot
    ) {
      return
    }

    apply(serverRow, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())
    markClean(existing)
  }

  internal func markEventClean(id: String) {
    guard let existing = try? getEvent(id: id) else { return }

    markClean(existing)
  }

  internal func markEventDeleted(
    id: String,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?
  ) {
    guard let existing = try? getEvent(id: id) else { return }

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    markClean(existing)
  }

  internal func resolveEventConflictKeepServer(id: String, serverSnapshot: EventServerSnapshot) {
    guard let existing = try? getEvent(id: id) else { return }

    let dateFormatter = isoDateFormatter

    existing.startDate = dateFormatter.date(from: serverSnapshot.startDate) ?? existing.startDate
    existing.endDate = dateFormatter.date(from: serverSnapshot.endDate) ?? existing.endDate
    existing.isAllDay = serverSnapshot.isAllDay
    existing.startTime = serverSnapshot.startTime
    existing.endTime = serverSnapshot.endTime
    existing.note = serverSnapshot.note
    existing.notificationMinutesArray =
      LocalEvent.normalizedReminderMinutes(serverSnapshot.notificationMinutesArray)
    existing.notificationAnchorTime =
      LocalEvent.normalizedAnchorTime(serverSnapshot.notificationAnchorTime)
    existing.serverDeletedAt = serverSnapshot.deletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverSnapshot.updatedAt, serverRevision: serverSnapshot.revision,
      snapshot: serverSnapshot.encoded())
    markClean(existing)
  }

  internal func resolveEventConflictKeepLocal(id: String, serverRevision: Int64) {
    guard let existing = try? getEvent(id: id) else { return }

    queueLocalVersion(existing, serverRevision: serverRevision)
  }

  // MARK: - Push Operations for Recurring Shifts

  // swiftlint:disable:next function_parameter_count
  internal func markRecurringShiftPushed(
    id: String,
    serverRow: SyncRecurringShiftRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: RecurringShiftServerSnapshot,
    baseline: SyncPushBaseline
  ) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    if keepChangesMadeDuringPush(
      existing,
      baseline: baseline,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot
    ) {
      return
    }

    apply(serverRow, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())
    markClean(existing)
  }

  internal func markRecurringShiftClean(id: String) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    markClean(existing)
  }

  internal func markRecurringShiftDeleted(
    id: String,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?
  ) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    markClean(existing)
  }

  internal func resolveRecurringShiftConflictKeepServer(
    id: String, serverSnapshot: RecurringShiftServerSnapshot
  ) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    existing.jobId = serverSnapshot.jobId
    existing.startTime = serverSnapshot.startTime
    existing.endTime = serverSnapshot.endTime
    existing.repeatIntervalWeeks = serverSnapshot.repeatIntervalWeeks
    existing.selectedDays = serverSnapshot.selectedDays
    existing.endCondition = serverSnapshot.endCondition
    existing.exclusions = serverSnapshot.exclusions
    existing.dateSpecificPauseWindows = serverSnapshot.dateSpecificPauseWindows
    existing.dateSpecificSupplements = serverSnapshot.dateSpecificSupplements
    existing.dateSpecificNotes = serverSnapshot.dateSpecificNotes
    existing.serverDeletedAt = serverSnapshot.deletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverSnapshot.updatedAt, serverRevision: serverSnapshot.revision,
      snapshot: serverSnapshot.encoded())
    markClean(existing)
  }

  internal func resolveRecurringShiftConflictKeepLocal(id: String, serverRevision: Int64) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    queueLocalVersion(existing, serverRevision: serverRevision)
  }

  // MARK: - Push Operations for Wage Snapshots

  // swiftlint:disable:next function_parameter_count
  internal func markWageSnapshotPushed(
    id: String,
    serverRow: SyncWageSnapshotRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: WageSnapshotServerSnapshot,
    baseline: SyncPushBaseline
  ) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    if keepChangesMadeDuringPush(
      existing,
      baseline: baseline,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot
    ) {
      return
    }

    apply(serverRow, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())
    markClean(existing)
  }

  internal func markWageSnapshotClean(id: String) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    markClean(existing)
  }

  internal func markWageSnapshotDeleted(
    id: String,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?
  ) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    markClean(existing)
  }

  internal func resolveWageSnapshotConflictKeepServer(
    id: String, serverSnapshot: WageSnapshotServerSnapshot
  ) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    let dateFormatter = isoDateFormatter

    existing.jobId = serverSnapshot.jobId
    existing.fromDate = serverSnapshot.fromDate.flatMap { dateFormatter.date(from: $0) }
    existing.hourlyWage = serverSnapshot.hourlyWage
    existing.wageLevel = serverSnapshot.wageLevel
    existing.tariffTypeId = serverSnapshot.tariffTypeId
    existing.supplements = serverSnapshot.supplements
    existing.overtime = serverSnapshot.overtime
    existing.taxEnabled = serverSnapshot.taxEnabled
    existing.taxPercentage = serverSnapshot.taxPercentage
    existing.breakEnabled = serverSnapshot.breakEnabled
    existing.breakMethod = serverSnapshot.breakMethod
    existing.breakThresholdHours = serverSnapshot.breakThresholdHours
    existing.breakDeductionMinutes = serverSnapshot.breakDeductionMinutes
    existing.breakOffsetMinutes = serverSnapshot.breakOffsetMinutes
    existing.wageAddition = serverSnapshot.wageAddition
    existing.serverDeletedAt = serverSnapshot.deletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverSnapshot.updatedAt, serverRevision: serverSnapshot.revision,
      snapshot: serverSnapshot.encoded())
    markClean(existing)
  }

  internal func resolveWageSnapshotConflictKeepLocal(id: String, serverRevision: Int64) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    queueLocalVersion(existing, serverRevision: serverRevision)
  }

  // MARK: - Push Operations for User Settings

  // swiftlint:disable:next function_parameter_count
  internal func markUserSettingsPushed(
    userId: String,
    serverRow: SyncUserSettingsRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: UserSettingsServerSnapshot,
    baseline: SyncPushBaseline
  ) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    if keepChangesMadeDuringPush(
      existing,
      baseline: baseline,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRevision,
      snapshot: snapshot
    ) {
      return
    }

    apply(serverRow, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())
    markClean(existing)
  }

  internal func markUserSettingsClean(userId: String) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    markClean(existing)
  }

  internal func resolveUserSettingsConflictKeepServer(
    userId: String, serverSnapshot: UserSettingsServerSnapshot
  ) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    existing.monthlyGoal = serverSnapshot.monthlyGoal
    existing.monthlyGoalsByMonth = serverSnapshot.monthlyGoalsByMonth
    existing.defaultShiftsView = serverSnapshot.defaultShiftsView
    existing.profilePictureUrl = serverSnapshot.profilePictureUrl
    existing.payrollDay = serverSnapshot.payrollDay
    existing.theme = serverSnapshot.theme
    existing.calendarContentColorStyle = serverSnapshot.calendarContentColorStyle
    existing.showDashboardClockButtons = serverSnapshot.showDashboardClockButtons
    existing.halfTaxMonth = serverSnapshot.halfTaxMonth
    existing.currency = serverSnapshot.currency
    existing.defaultStartupTab = serverSnapshot.defaultStartupTab
    existing.lastActive = serverSnapshot.lastActive
    adoptServerValues(
      existing, serverUpdatedAt: serverSnapshot.updatedAt, serverRevision: serverSnapshot.revision,
      snapshot: serverSnapshot.encoded())
    markClean(existing)
  }

  internal func resolveUserSettingsConflictKeepLocal(userId: String, serverRevision: Int64) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    queueLocalVersion(existing, serverRevision: serverRevision)
  }
}
