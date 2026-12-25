import Foundation
import SwiftData

extension LocalStoreActor {

  // MARK: - Sync Update Operations for Jobs

  /// Copies the server row's values, except the fields whose local edit still has to be pushed.
  internal func apply(
    _ serverRow: SyncJobRow, archivedAt: Date?, deletedAt: Date?, to existing: LocalJob,
    keepingLocal: Set<JobField> = []
  ) {
    func merge(_ field: JobField, _ copy: () -> Void) {
      if !keepingLocal.contains(field) { copy() }
    }

    merge(.name) { existing.name = serverRow.name }
    merge(.color) { existing.color = serverRow.color }
    merge(.currency) { existing.currency = serverRow.currency }
    merge(.isDefault) { existing.isDefault = serverRow.is_default }
    merge(.sortOrder) { existing.sortOrder = serverRow.sort_order }
    merge(.payrollDay) { existing.payrollDay = serverRow.payroll_day }
    merge(.halfTaxMonth) { existing.halfTaxMonth = serverRow.half_tax_month }
    merge(.payPeriod) { existing.payPeriodJSON = serverRow.pay_period?.storageJSON }
    merge(.payPeriodHistory) {
      existing.payPeriodHistoryJSON = serverRow.pay_period_history.payPeriodHistoryStorageJSON
    }
    merge(.paydayHistory) {
      existing.paydayHistoryJSON = serverRow.payday_history.paydayHistoryStorageJSON
    }
    merge(.monthlyGoal) { existing.monthlyGoal = serverRow.monthly_goal }
    merge(.archivedAt) { existing.archivedAt = archivedAt }
    merge(.deletedAt) { existing.deletedAt = deletedAt }
  }

  @discardableResult
  // swiftlint:disable:next function_parameter_count
  internal func updateJobFromServer(
    id: String,
    serverRow: SyncJobRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    archivedAt: Date?,
    deletedAt: Date?,
    snapshot: JobServerSnapshot
  ) -> Bool {
    guard let existing = try? getJob(id: id) else { return false }

    // The coordinator read the sync status outside this actor. Check it again here so a local
    // edit made since then is not overwritten.
    guard existing.syncStatus == .clean else {
      return false
    }

    apply(serverRow, archivedAt: archivedAt, deletedAt: deletedAt, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())

    return true
  }

  internal func markJobConflict(id: String, serverSnapshot: JobServerSnapshot?) {
    guard let existing = try? getJob(id: id) else { return }

    markConflict(existing, serverSnapshot: serverSnapshot)
  }

  internal func updateJobConflictSnapshot(id: String, serverSnapshot: JobServerSnapshot) {
    guard let existing = try? getJob(id: id) else { return }

    existing.conflictServerSnapshot = serverSnapshot.encoded()
  }

  // swiftlint:disable:next function_parameter_count
  internal func autoMergeJob(
    id: String,
    serverRow: SyncJobRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    archivedAt: Date?,
    deletedAt: Date?,
    newSnapshot: JobServerSnapshot
  ) {
    guard let existing = try? getJob(id: id) else { return }

    // Read the dirty fields here, in the same actor turn as the merge, so a local edit saved
    // after the coordinator read the row is kept.
    let localDirtyFields = SyncMerge.fieldsToKeepLocally(existing, server: newSnapshot)

    apply(
      serverRow, archivedAt: archivedAt, deletedAt: deletedAt, to: existing,
      keepingLocal: localDirtyFields)

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.lastSyncedSnapshot = newSnapshot.encoded()
    settleMergedDirtyFields(existing, keepingLocal: localDirtyFields)
  }

  // MARK: - Sync Update Operations for User Shifts

  /// Copies the server row's values, except the fields whose local edit still has to be pushed.
  internal func apply(
    _ serverRow: SyncShiftRow, to existing: LocalUserShift, keepingLocal: Set<UserShiftField> = []
  ) {
    func merge(_ field: UserShiftField, _ copy: () -> Void) {
      if !keepingLocal.contains(field) { copy() }
    }
    let dateFormatter = isoDateFormatter

    merge(.jobId) {
      existing.jobId = serverRow.job_id
    }
    merge(.shiftDate) {
      existing.shiftDate = dateFormatter.date(from: serverRow.shift_date) ?? existing.shiftDate
    }
    merge(.startTime) {
      existing.startTime = serverRow.start_time
    }
    merge(.endTime) {
      existing.endTime = serverRow.end_time
    }
    merge(.note) {
      existing.note = ShiftNoteSupport.normalize(serverRow.note)
    }
    merge(.customPauseWindows) {
      existing.customPauseWindows = PauseWindowSupport.normalize(serverRow.custom_pause_windows)
        .flatMap { try? kCanonicalJSONEncoder.encode($0) }
    }
    merge(.customSupplements) {
      existing.customSupplements = serverRow.custom_supplements.flatMap { value in
        try? kCanonicalJSONEncoder.encode(value)
      }
    }
  }

  @discardableResult
  internal func updateShiftFromServer(
    id: String,
    serverRow: SyncShiftRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    snapshot: UserShiftServerSnapshot
  ) -> Bool {
    guard let existing = try? getUserShift(id: id) else { return false }

    // The coordinator read the sync status outside this actor. Check it again here so a local
    // edit made since then is not overwritten.
    guard existing.syncStatus == .clean else {
      return false
    }

    apply(serverRow, to: existing)
    existing.serverDeletedAt = serverDeletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())

    return true
  }

  internal func markShiftConflict(id: String, serverSnapshot: UserShiftServerSnapshot?) {
    guard let existing = try? getUserShift(id: id) else { return }

    markConflict(existing, serverSnapshot: serverSnapshot)
  }

  internal func updateShiftConflictSnapshot(id: String, serverSnapshot: UserShiftServerSnapshot) {
    guard let existing = try? getUserShift(id: id) else { return }

    existing.conflictServerSnapshot = serverSnapshot.encoded()
  }

  internal func autoMergeShift(  // swiftlint:disable:this function_parameter_count
    id: String,
    serverRow: SyncShiftRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    newSnapshot: UserShiftServerSnapshot
  ) {
    guard let existing = try? getUserShift(id: id) else { return }

    // Read the dirty fields here, in the same actor turn as the merge, so a local edit saved
    // after the coordinator read the row is kept.
    let localDirtyFields = SyncMerge.fieldsToKeepLocally(existing, server: newSnapshot)

    apply(serverRow, to: existing, keepingLocal: localDirtyFields)

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    existing.lastSyncedSnapshot = newSnapshot.encoded()
    settleMergedDirtyFields(existing, keepingLocal: localDirtyFields)
  }

  // MARK: - Sync Update Operations for Events

  /// Copies the server row's values, except the fields whose local edit still has to be pushed.
  internal func apply(
    _ serverRow: SyncEventRow, to existing: LocalEvent, keepingLocal: Set<EventField> = []
  ) {
    func merge(_ field: EventField, _ copy: () -> Void) {
      if !keepingLocal.contains(field) { copy() }
    }
    let dateFormatter = isoDateFormatter

    merge(.startDate) {
      existing.startDate = dateFormatter.date(from: serverRow.start_date) ?? existing.startDate
    }
    merge(.endDate) {
      existing.endDate = dateFormatter.date(from: serverRow.end_date) ?? existing.endDate
    }
    merge(.isAllDay) {
      existing.isAllDay = serverRow.is_all_day
    }
    merge(.startTime) {
      existing.startTime = serverRow.start_time
    }
    merge(.endTime) {
      existing.endTime = serverRow.end_time
    }
    merge(.note) {
      existing.note = serverRow.note
    }
    merge(.notificationMinutesArray) {
      existing.notificationMinutesArray =
        LocalEvent.normalizedReminderMinutes(serverRow.notification_minutes_array)
    }
    merge(.notificationAnchorTime) {
      existing.notificationAnchorTime =
        LocalEvent.normalizedAnchorTime(serverRow.notification_anchor_time)
    }
  }

  @discardableResult
  internal func updateEventFromServer(
    id: String,
    serverRow: SyncEventRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    snapshot: EventServerSnapshot
  ) -> Bool {
    guard let existing = try? getEvent(id: id) else { return false }

    // The coordinator read the sync status outside this actor. Check it again here so a local
    // edit made since then is not overwritten.
    guard existing.syncStatus == .clean else {
      return false
    }

    apply(serverRow, to: existing)
    existing.serverDeletedAt = serverDeletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())

    return true
  }

  internal func markEventConflict(id: String, serverSnapshot: EventServerSnapshot?) {
    guard let existing = try? getEvent(id: id) else { return }

    markConflict(existing, serverSnapshot: serverSnapshot)
  }

  internal func updateEventConflictSnapshot(id: String, serverSnapshot: EventServerSnapshot) {
    guard let existing = try? getEvent(id: id) else { return }

    existing.conflictServerSnapshot = serverSnapshot.encoded()
  }

  // swiftlint:disable:next function_parameter_count
  internal func autoMergeEvent(
    id: String,
    serverRow: SyncEventRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    newSnapshot: EventServerSnapshot
  ) {
    guard let existing = try? getEvent(id: id) else { return }

    // Read the dirty fields here, in the same actor turn as the merge, so a local edit saved
    // after the coordinator read the row is kept.
    let localDirtyFields = SyncMerge.fieldsToKeepLocally(existing, server: newSnapshot)

    apply(serverRow, to: existing, keepingLocal: localDirtyFields)

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    existing.lastSyncedSnapshot = newSnapshot.encoded()
    settleMergedDirtyFields(existing, keepingLocal: localDirtyFields)
  }

  // MARK: - Sync Update Operations for Recurring Shifts

  /// Copies the server row's values, except the fields whose local edit still has to be pushed.
  internal func apply(
    _ serverRow: SyncRecurringShiftRow, to existing: LocalRecurringShift,
    keepingLocal: Set<RecurringShiftField> = []
  ) {
    func merge(_ field: RecurringShiftField, _ copy: () -> Void) {
      if !keepingLocal.contains(field) { copy() }
    }

    merge(.jobId) {
      existing.jobId = serverRow.job_id
    }
    merge(.startTime) {
      existing.startTime = serverRow.cleanStartTime
    }
    merge(.endTime) {
      existing.endTime = serverRow.cleanEndTime
    }
    merge(.repeatIntervalWeeks) {
      existing.repeatIntervalWeeks = serverRow.repeat_interval_weeks
    }
    merge(.selectedDays) {
      existing.selectedDays = (try? kCanonicalJSONEncoder.encode(serverRow.selected_days)) ?? Data()
    }
    merge(.endCondition) {
      existing.endCondition = serverRow.end_condition.flatMap { value in
        try? kCanonicalJSONEncoder.encode(value)
      }
    }
    merge(.exclusions) {
      existing.exclusions = serverRow.exclusions.flatMap { try? kCanonicalJSONEncoder.encode($0) }
    }
    merge(.dateSpecificPauseWindows) {
      existing.dateSpecificPauseWindows =
        PauseWindowSupport.normalize(serverRow.date_specific_pause_windows)
        .flatMap { try? kCanonicalJSONEncoder.encode($0) }
    }
    merge(.dateSpecificSupplements) {
      existing.dateSpecificSupplements = serverRow.date_specific_supplements.flatMap { value in
        try? kCanonicalJSONEncoder.encode(value)
      }
    }
    merge(.dateSpecificNotes) {
      existing.dateSpecificNotes =
        ShiftNoteSupport.normalizeDateSpecificNotes(serverRow.date_specific_notes)
        .flatMap { try? kCanonicalJSONEncoder.encode($0) }
    }
  }

  @discardableResult
  internal func updateRecurringShiftFromServer(
    id: String,
    serverRow: SyncRecurringShiftRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    snapshot: RecurringShiftServerSnapshot
  ) -> Bool {
    guard let existing = try? getRecurringShift(id: id) else { return false }

    // The coordinator read the sync status outside this actor. Check it again here so a local
    // edit made since then is not overwritten.
    guard existing.syncStatus == .clean else {
      return false
    }

    apply(serverRow, to: existing)
    existing.serverDeletedAt = serverDeletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())

    return true
  }

  internal func markRecurringShiftConflict(
    id: String, serverSnapshot: RecurringShiftServerSnapshot?
  ) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    markConflict(existing, serverSnapshot: serverSnapshot)
  }

  internal func updateRecurringShiftConflictSnapshot(
    id: String, serverSnapshot: RecurringShiftServerSnapshot
  ) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    existing.conflictServerSnapshot = serverSnapshot.encoded()
  }

  // swiftlint:disable:next function_parameter_count
  internal func autoMergeRecurringShift(
    id: String,
    serverRow: SyncRecurringShiftRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    newSnapshot: RecurringShiftServerSnapshot
  ) {
    guard let existing = try? getRecurringShift(id: id) else { return }

    // Read the dirty fields here, in the same actor turn as the merge, so a local edit saved
    // after the coordinator read the row is kept.
    var localDirtyFields = SyncMerge.fieldsToKeepLocally(existing, server: newSnapshot)
    mergeDatesChangedOnBothSides(existing, serverRow: serverRow, keepingLocal: &localDirtyFields)

    apply(serverRow, to: existing, keepingLocal: localDirtyFields)

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    existing.lastSyncedSnapshot = newSnapshot.encoded()
    settleMergedDirtyFields(existing, keepingLocal: localDirtyFields)
  }

  // MARK: - Sync Update Operations for Wage Snapshots

  /// Copies the server row's values, except the fields whose local edit still has to be pushed.
  internal func apply(
    _ serverRow: SyncWageSnapshotRow, to existing: LocalWageSnapshot,
    keepingLocal: Set<WageSnapshotField> = []
  ) {
    func merge(_ field: WageSnapshotField, _ copy: () -> Void) {
      if !keepingLocal.contains(field) { copy() }
    }
    let dateFormatter = isoDateFormatter

    merge(.jobId) { existing.jobId = serverRow.job_id }
    merge(.fromDate) {
      existing.fromDate = serverRow.from_date.flatMap { dateFormatter.date(from: $0) }
    }
    merge(.hourlyWage) { existing.hourlyWage = serverRow.hourly_wage }
    merge(.wageLevel) { existing.wageLevel = serverRow.wage_level }
    merge(.tariffTypeId) { existing.tariffTypeId = serverRow.tariff_type_id }
    merge(.supplements) {
      existing.supplements = (try? kCanonicalJSONEncoder.encode(serverRow.supplements)) ?? Data()
    }
    merge(.overtime) {
      existing.overtime =
        (try? kCanonicalJSONEncoder.encode(serverRow.overtime ?? .disabled)) ?? Data()
    }
    merge(.taxEnabled) { existing.taxEnabled = serverRow.tax_enabled }
    merge(.taxPercentage) { existing.taxPercentage = serverRow.tax_percentage }
    merge(.breakEnabled) { existing.breakEnabled = serverRow.break_enabled }
    merge(.breakMethod) { existing.breakMethod = serverRow.break_method }
    merge(.breakThresholdHours) {
      existing.breakThresholdHours = serverRow.break_threshold_hours
    }
    merge(.breakDeductionMinutes) {
      existing.breakDeductionMinutes = serverRow.break_deduction_minutes
    }
    merge(.breakOffsetMinutes) {
      existing.breakOffsetMinutes = serverRow.break_offset_minutes
    }
    merge(.wageAddition) { existing.wageAddition = serverRow.wage_addition }
  }

  @discardableResult
  internal func updateWageSnapshotFromServer(
    id: String,
    serverRow: SyncWageSnapshotRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    snapshot: WageSnapshotServerSnapshot
  ) -> Bool {
    guard let existing = try? getWageSnapshot(id: id) else { return false }

    // The coordinator read the sync status outside this actor. Check it again here so a local
    // edit made since then is not overwritten.
    guard existing.syncStatus == .clean else {
      return false
    }

    apply(serverRow, to: existing)
    existing.serverDeletedAt = serverDeletedAt
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())

    return true
  }

  internal func markWageSnapshotConflict(id: String, serverSnapshot: WageSnapshotServerSnapshot?) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    markConflict(existing, serverSnapshot: serverSnapshot)
  }

  internal func updateWageSnapshotConflictSnapshot(
    id: String, serverSnapshot: WageSnapshotServerSnapshot
  ) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    existing.conflictServerSnapshot = serverSnapshot.encoded()
  }

  // swiftlint:disable:next function_parameter_count
  internal func autoMergeWageSnapshot(
    id: String,
    serverRow: SyncWageSnapshotRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date?,
    newSnapshot: WageSnapshotServerSnapshot
  ) {
    guard let existing = try? getWageSnapshot(id: id) else { return }

    // Read the dirty fields here, in the same actor turn as the merge, so a local edit saved
    // after the coordinator read the row is kept.
    let localDirtyFields = SyncMerge.fieldsToKeepLocally(existing, server: newSnapshot)

    apply(serverRow, to: existing, keepingLocal: localDirtyFields)

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.serverDeletedAt = serverDeletedAt
    existing.lastSyncedSnapshot = newSnapshot.encoded()
    settleMergedDirtyFields(existing, keepingLocal: localDirtyFields)
  }

  // MARK: - Sync Update Operations for User Settings

  @discardableResult
  internal func updateUserSettingsFromServer(
    userId: String,
    serverRow: SyncUserSettingsRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    snapshot: UserSettingsServerSnapshot
  ) -> Bool {
    guard let existing = try? getUserSettings(userId: userId) else { return false }

    // The coordinator read the sync status outside this actor. Check it again here so a local
    // edit made since then is not overwritten.
    guard existing.syncStatus == .clean else {
      return false
    }

    apply(serverRow, to: existing)
    adoptServerValues(
      existing, serverUpdatedAt: serverUpdatedAt, serverRevision: serverRevision,
      snapshot: snapshot.encoded())

    return true
  }

  internal func markUserSettingsConflict(
    userId: String, serverSnapshot: UserSettingsServerSnapshot?
  ) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    markConflict(existing, serverSnapshot: serverSnapshot)
  }

  internal func updateUserSettingsConflictSnapshot(
    userId: String, serverSnapshot: UserSettingsServerSnapshot
  ) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    existing.conflictServerSnapshot = serverSnapshot.encoded()
  }

  /// Copies the server row's values, except the fields whose local edit still has to be pushed.
  internal func apply(
    _ serverRow: SyncUserSettingsRow, to existing: LocalUserSettings,
    keepingLocal: Set<UserSettingsField> = []
  ) {
    let dateFormatter = FormatterCache.iso8601Formatter()

    func merge(_ field: UserSettingsField, _ copy: () -> Void) {
      if !keepingLocal.contains(field) { copy() }
    }

    merge(.monthlyGoal) { existing.monthlyGoal = serverRow.monthly_goal }
    merge(.monthlyGoalsByMonth) {
      existing.monthlyGoalsByMonth = serverRow.monthly_goals_by_month ?? [:]
    }
    merge(.defaultShiftsView) {
      existing.defaultShiftsView = serverRow.default_shifts_view
    }
    merge(.profilePictureUrl) {
      existing.profilePictureUrl = serverRow.profile_picture_url
    }
    merge(.payrollDay) { existing.payrollDay = serverRow.payroll_day }
    merge(.theme) { existing.theme = serverRow.theme }
    merge(.calendarContentColorStyle) {
      existing.calendarContentColorStyle = serverRow.calendar_content_color_style ?? "workplace"
    }
    merge(.showDashboardClockButtons) {
      existing.showDashboardClockButtons = serverRow.show_dashboard_clock_buttons ?? true
    }
    merge(.halfTaxMonth) { existing.halfTaxMonth = serverRow.half_tax_month }
    merge(.currency) { existing.currency = serverRow.currency }
    merge(.defaultStartupTab) {
      existing.defaultStartupTab = serverRow.default_startup_tab
    }
    merge(.lastActive) {
      existing.lastActive = serverRow.last_active.flatMap { dateFormatter.date(from: $0) }
    }
    existing.createdAt = serverRow.created_at.flatMap { dateFormatter.date(from: $0) }
  }

  internal func autoMergeUserSettings(
    userId: String,
    serverRow: SyncUserSettingsRow,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    newSnapshot: UserSettingsServerSnapshot
  ) {
    guard let existing = try? getUserSettings(userId: userId) else { return }

    // Read the dirty fields here, in the same actor turn as the merge, so a local edit saved
    // after the coordinator read the row is kept.
    var localDirtyFields = SyncMerge.fieldsToKeepLocally(existing, server: newSnapshot)
    mergeMonthlyGoalsChangedOnBothSides(
      existing, serverRow: serverRow, keepingLocal: &localDirtyFields)

    apply(serverRow, to: existing, keepingLocal: localDirtyFields)

    existing.serverUpdatedAt = serverUpdatedAt
    existing.serverRevision = serverRevision
    existing.lastSyncedSnapshot = newSnapshot.encoded()
    settleMergedDirtyFields(existing, keepingLocal: localDirtyFields)
  }
}
