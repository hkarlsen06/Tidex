import SwiftData
import XCTest

@testable import Tidex

@MainActor
internal final class SyncPushMergeTests: XCTestCase {
  private let userId: String = "user-1"
  private let shiftId: String = "shift-1"

  private func makeStoreActor() throws -> LocalStoreActor {
    let schema = Schema([
      LocalJob.self,
      LocalUserShift.self,
      LocalEvent.self,
      LocalRecurringShift.self,
      LocalWageSnapshot.self,
      LocalPayrollAdjustment.self,
      LocalUserSettings.self,
      LocalNotificationPreferences.self,
      LocalSyncState.self,
      LocalSharedShift.self,
      LocalSharer.self,
      LocalShiftPreview.self,
      LocalSharedShiftFetchRecord.self,
    ])
    let configuration = ModelConfiguration(
      schema: schema,
      isStoredInMemoryOnly: true,
      allowsSave: true
    )
    let container = try ModelContainer(for: schema, configurations: [configuration])
    return LocalStoreActor(modelContainer: container)
  }

  private func makeShift(in store: LocalStoreActor) async throws -> LocalUserShift {
    _ = try await store.createUserShift(
      id: shiftId,
      userId: userId,
      jobId: "job-1",
      shiftDate: Date.fromDateAndTime("2026-03-02", time: "00:00") ?? Date(),
      startTime: "09:00",
      endTime: "17:00",
      customSupplements: nil
    )
    return try await storedShift(in: store)
  }

  /// The row as stored now. A copy doesn't follow later changes, so read again after each store call.
  private func storedShift(in store: LocalStoreActor) async throws -> LocalUserShift {
    let record = try await store.userShiftCopy(id: shiftId)
    return try XCTUnwrap(record)
  }

  private func serverShift(
    startTime: String,
    revision: Int64,
    updatedAt: Date
  ) -> (row: SyncShiftRow, snapshot: UserShiftServerSnapshot) {
    let row = SyncShiftRow(
      id: shiftId,
      user_id: userId,
      job_id: "job-1",
      shift_date: "2026-03-02",
      start_time: startTime,
      end_time: "17:00",
      note: nil,
      custom_pause_windows: nil,
      custom_supplements: nil,
      created_at: nil,
      updated_at: ISO8601DateFormatter().string(from: updatedAt),
      revision: revision,
      deleted_at: nil
    )
    let snapshot = UserShiftServerSnapshot.from(
      jobId: row.job_id,
      shiftDate: row.shift_date,
      startTime: row.start_time,
      endTime: row.end_time,
      note: row.note,
      customPauseWindows: nil,
      customSupplements: nil,
      updatedAt: updatedAt,
      revision: revision,
      deletedAt: nil
    )
    return (row, snapshot)
  }

  private func markPushed(
    _ store: LocalStoreActor,
    startTime: String,
    revision: Int64,
    baseline: SyncPushBaseline
  ) async {
    let server = serverShift(startTime: startTime, revision: revision, updatedAt: Date())
    await store.markShiftPushed(
      id: shiftId,
      serverRow: server.row,
      serverUpdatedAt: server.snapshot.updatedAt,
      serverRevision: revision,
      snapshot: server.snapshot,
      baseline: baseline
    )
  }

  // MARK: - A: push completion versus local changes in flight

  internal func testPushCompletionKeepsEditMadeWhileInFlight() async throws {
    let store = try makeStoreActor()
    let shift = try await makeShift(in: store)
    let baseline = SyncPushBaseline(shift)

    // The user edits the shift while the insert request is in flight.
    _ = try await store.updateUserShift(
      id: shiftId,
      shiftDate: nil,
      startTime: "10:00",
      endTime: nil
    )
    await markPushed(store, startTime: "09:00", revision: 1, baseline: baseline)

    let stored = try await storedShift(in: store)
    XCTAssertEqual(stored.startTime, "10:00")
    XCTAssertEqual(stored.syncStatus, .dirty)
    XCTAssertTrue(stored.dirtyFieldKeys.contains(.startTime))
    XCTAssertEqual(stored.serverRevision, 1, "The next push must update, not insert again")
  }

  internal func testPushCompletionSettlesAcknowledgedFieldsWhenAnotherFieldChangedInFlight()
    async throws
  {
    let store = try makeStoreActor()
    let shift = try await makeEditedSyncedShift(in: store)
    let baseline = SyncPushBaseline(shift)

    // The push of start 10:00 is in flight when the user changes the end time.
    _ = try await store.updateUserShift(
      id: shiftId, shiftDate: nil, startTime: nil, endTime: "18:00")
    await markPushed(store, startTime: "10:00", revision: 2, baseline: baseline)

    // The server acknowledged 10:00. If start stayed dirty, a later edit of the start time on
    // another device would be overwritten by this device's already sent value.
    let stored = try await storedShift(in: store)
    XCTAssertEqual(stored.dirtyFieldKeys, [.endTime])
    XCTAssertEqual(stored.syncStatus, .dirty)
    XCTAssertEqual(stored.startTime, "10:00")
    XCTAssertEqual(stored.endTime, "18:00")
    XCTAssertEqual(stored.serverRevision, 2)
  }

  internal func testPushCompletionKeepsDeleteMadeWhileInFlight() async throws {
    let store = try makeStoreActor()
    let shift = try await makeShift(in: store)
    let baseline = SyncPushBaseline(shift)

    _ = try await store.markShiftPendingDelete(id: shiftId)
    await markPushed(store, startTime: "09:00", revision: 1, baseline: baseline)

    let stored = try await storedShift(in: store)
    XCTAssertEqual(stored.syncStatus, .pendingDelete)
    XCTAssertEqual(stored.serverRevision, 1, "The delete must target the inserted revision")
  }

  // MARK: - B: row rejections do not stop the sync

  internal func testServerDataRejectionsAreRowLevel() {
    let codes = [
      "invalid_row", "currency_immutable", "default_job_exists", "job_has_active_dependents",
      "job_not_available", "id_taken",
    ]
    for code in codes {
      XCTAssertTrue(
        SyncCoordinator.isRowRejection(ConvexAPI.Failure.server(code: code, message: "rejected")),
        code)
    }
    XCTAssertTrue(
      SyncCoordinator.isRowRejection(SyncEncodingError.emptyUpdatePayload(type: "user_shifts")))
  }

  internal func testTransportAndAuthErrorsStillStopTheSync() {
    XCTAssertFalse(SyncCoordinator.isRowRejection(ConvexAPI.Failure.notSignedIn))
    XCTAssertFalse(SyncCoordinator.isRowRejection(ConvexAPI.Failure.badResponse(status: 502)))
    XCTAssertFalse(
      SyncCoordinator.isRowRejection(ConvexAPI.Failure.server(code: nil, message: "Server Error")))
    XCTAssertFalse(SyncCoordinator.isRowRejection(URLError(.timedOut)))
    XCTAssertFalse(SyncCoordinator.isRowRejection(CancellationError()))
    // A sync that outlived an account switch sends the old user's row with the new user's
    // token, and the server refuses it with `wrong_user`. The row belongs to the old user and
    // must stay queued for them, not become a conflict that can end with the row dropped.
    let wrongUser = ConvexAPI.Failure.server(code: "wrong_user", message: "Wrong user")
    XCTAssertFalse(SyncCoordinator.isRowRejection(wrongUser))
    XCTAssertTrue(SyncCoordinator.isWrongUser(wrongUser))
  }

  // MARK: - C: merging a newer server row into a dirty row

  private func makeEditedSyncedShift(in store: LocalStoreActor) async throws -> LocalUserShift {
    let shift = try await makeShift(in: store)
    await markPushed(store, startTime: "09:00", revision: 1, baseline: SyncPushBaseline(shift))
    _ = try await store.updateUserShift(
      id: shiftId,
      shiftDate: nil,
      startTime: "10:00",
      endTime: nil
    )
    return try await storedShift(in: store)
  }

  private func merge(
    _ store: LocalStoreActor,
    _ shift: LocalUserShift,
    serverStartTime: String,
    serverUpdatedAt: Date
  ) async {
    let server = serverShift(startTime: serverStartTime, revision: 2, updatedAt: serverUpdatedAt)
    await store.autoMergeShift(
      id: shiftId,
      serverRow: server.row,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: 2,
      serverDeletedAt: nil,
      newSnapshot: server.snapshot
    )
  }

  internal func testIdenticalValuesOnBothSidesAreNotAConflict() async throws {
    let store = try makeStoreActor()
    let shift = try await makeEditedSyncedShift(in: store)

    // The edit was pushed and committed, but the request timed out locally.
    await merge(store, shift, serverStartTime: "10:00", serverUpdatedAt: Date())

    let stored = try await storedShift(in: store)
    XCTAssertEqual(stored.syncStatus, .clean)
    XCTAssertEqual(stored.dirtyFieldKeys, [])
    XCTAssertEqual(stored.startTime, "10:00")
    XCTAssertEqual(stored.serverRevision, 2)
  }

  internal func testRealConflictKeepsNewerLocalEdit() async throws {
    let store = try makeStoreActor()
    let shift = try await makeEditedSyncedShift(in: store)

    await merge(
      store, shift, serverStartTime: "11:00",
      serverUpdatedAt: shift.localUpdatedAt.addingTimeInterval(-60))

    let stored = try await storedShift(in: store)
    XCTAssertEqual(stored.syncStatus, .dirty)
    XCTAssertEqual(stored.dirtyFieldKeys, [.startTime])
    XCTAssertEqual(stored.startTime, "10:00")
    XCTAssertEqual(stored.serverRevision, 2)
  }

  internal func testTimedOutPushKeepsSubsequentEditAndSettlesOnAcknowledgement() async throws {
    let store = try makeStoreActor()
    _ = try await makeEditedSyncedShift(in: store)

    // A push of 10:00 is in flight. The user edits again before it reaches the server.
    _ = try await store.updateUserShift(
      id: shiftId, shiftDate: nil, startTime: "11:00", endTime: nil)
    let edited = try await storedShift(in: store)
    let serverUpdatedAt = edited.localUpdatedAt.addingTimeInterval(60)

    // The response is lost. A later pull sees the delayed 10:00 write.
    await merge(store, edited, serverStartTime: "10:00", serverUpdatedAt: serverUpdatedAt)

    let merged = try await storedShift(in: store)
    XCTAssertEqual(merged.startTime, "11:00")
    XCTAssertEqual(merged.syncStatus, .dirty)
    XCTAssertEqual(merged.dirtyFieldKeys, [.startTime])
    XCTAssertEqual(merged.serverRevision, 2)

    await markPushed(store, startTime: "11:00", revision: 3, baseline: SyncPushBaseline(merged))

    let acknowledged = try await storedShift(in: store)
    XCTAssertEqual(acknowledged.startTime, "11:00")
    XCTAssertEqual(acknowledged.syncStatus, .clean)
    XCTAssertEqual(acknowledged.dirtyFieldKeys, [])
  }
}

// MARK: - D: a job's payday and its history merge as one value

extension SyncPushMergeTests {
  internal func testPaydayEditKeepsItsPaydayWhenAnotherDeviceChangedThePayday() async throws {
    let store = try makeStoreActor()
    let job = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: true, sortOrder: 0,
      payrollDay: 10, halfTaxMonth: nil, monthlyGoal: nil)
    await store.markJobClean(id: job.id)

    // Payouts before October were on the 5th. The payday from October stays the 10th.
    let local = PaydayTimeline(
      payrollDay: 10, history: [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 5)])
    _ = try await store.updateJobPayday(id: job.id, timeline: local)

    let serverJSON = """
      {"id": "\(job.id)", "user_id": "\(userId)", "name": "Store", "currency": "kr",
       "is_default": true, "sort_order": 0, "payroll_day": 15, "payday_history": [],
       "updated_at": "2026-10-02T12:00:00Z", "revision": 2}
      """
    let serverRow = try JSONDecoder().decode(SyncJobRow.self, from: Data(serverJSON.utf8))
    let serverUpdatedAt = try XCTUnwrap(ISO8601DateFormatter().date(from: serverRow.updated_at))
    await store.autoMergeJob(
      id: job.id, serverRow: serverRow, serverUpdatedAt: serverUpdatedAt, serverRevision: 2,
      archivedAt: nil, deletedAt: nil,
      newSnapshot: JobServerSnapshot.from(row: serverRow, updatedAt: serverUpdatedAt))

    let storedRecord = try await store.jobCopy(id: job.id)
    let merged = try XCTUnwrap(storedRecord).toJob()
    XCTAssertEqual(PaydayTimeline(job: merged, fallbackPayrollDay: 1), local)
    XCTAssertEqual(
      PayoutSchedule(job: merged, fallbackPayrollDay: 1).payoutDate(for: "2026-09-15"),
      "2026-10-05")
    XCTAssertEqual(try XCTUnwrap(storedRecord).dirtyFieldKeys, [.payrollDay, .paydayHistory])
  }
}

// MARK: - E: a job's pay period and its history merge as one value

extension SyncPushMergeTests {
  private func mergeServerJob(
    _ store: LocalStoreActor, id: String, payPeriod: String, history: String
  ) async throws {
    let serverJSON = """
      {"id": "\(id)", "user_id": "\(userId)", "name": "Store", "currency": "kr",
       "is_default": true, "sort_order": 0, "payroll_day": 20, "pay_period": \(payPeriod),
       "pay_period_history": \(history), "updated_at": "2026-11-02T12:00:00Z", "revision": 2}
      """
    let serverRow = try JSONDecoder().decode(SyncJobRow.self, from: Data(serverJSON.utf8))
    let serverUpdatedAt = try XCTUnwrap(ISO8601DateFormatter().date(from: serverRow.updated_at))
    await store.autoMergeJob(
      id: id, serverRow: serverRow, serverUpdatedAt: serverUpdatedAt, serverRevision: 2,
      archivedAt: nil, deletedAt: nil,
      newSnapshot: JobServerSnapshot.from(row: serverRow, updatedAt: serverUpdatedAt))
  }

  internal func testPayPeriodEditKeepsItsHistoryWhenAnotherDeviceChangedThePeriod() async throws {
    let store = try makeStoreActor()
    let job = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: true, sortOrder: 0,
      payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
    await store.markJobClean(id: job.id)

    // Calendar months until October. From November the 16th to the 15th.
    let local = try await store.changeJobPayPeriod(
      id: job.id, to: .monthly(startDay: 16, payoutMonthOffset: 0),
      afterWindowEnding: "2026-10-31")
    try await mergeServerJob(
      store, id: job.id,
      payPeriod: #"{"type": "biweekly", "anchorEnd": "2026-11-08", "payoutDelayDays": 4}"#,
      history: "null")

    let storedRecord = try await store.jobCopy(id: job.id)
    let merged = try XCTUnwrap(storedRecord).toJob()
    XCTAssertEqual(PayPeriodTimeline(job: merged), PayPeriodTimeline(job: local))
    XCTAssertEqual(
      PayoutSchedule(job: merged, fallbackPayrollDay: 1).payoutDate(for: "2026-10-10"),
      "2026-11-20")
    XCTAssertEqual(try XCTUnwrap(storedRecord).dirtyFieldKeys, [.payPeriod, .payPeriodHistory])
  }

  internal func testAPayPeriodChangeFromAnotherDeviceArrivesWithItsHistory() async throws {
    let store = try makeStoreActor()
    let job = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: true, sortOrder: 0,
      payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
    await store.markJobClean(id: job.id)
    _ = try await store.updateJobPaySettings(
      id: job.id, payrollDay: nil, halfTaxMonth: 12, monthlyGoal: nil, payPeriod: nil)

    try await mergeServerJob(
      store, id: job.id,
      payPeriod: #"{"type": "monthly", "startDay": 16, "payoutMonthOffset": 0}"#,
      history:
        #"[{"until": "2026-10-31", "pay_period": {"type": "monthly", "startDay": 1, "payoutMonthOffset": 1}}]"#
    )

    let storedRecord = try await store.jobCopy(id: job.id)
    let merged = try XCTUnwrap(storedRecord).toJob()
    let schedule = PayoutSchedule(job: merged, fallbackPayrollDay: 1)
    XCTAssertEqual(schedule.payoutDate(for: "2026-10-10"), "2026-11-20")
    XCTAssertEqual(schedule.payoutDate(for: "2026-11-05"), "2026-11-20")
    XCTAssertEqual(merged.half_tax_month, 12)
    XCTAssertEqual(try XCTUnwrap(storedRecord).dirtyFieldKeys, [.halfTaxMonth])
  }
}

// MARK: - F: each date of a repeating shift merges on its own

extension SyncPushMergeTests {
  private func makeRepeatingShift(
    in store: LocalStoreActor, removedDates: [String]? = nil
  ) async throws -> String {
    let created = try await store.createRecurringShift(
      userId: userId, jobId: "job-1", startTime: "09:00", endTime: "17:00",
      repeatIntervalWeeks: 1, selectedDays: ["1": "2026-05-04"], endCondition: nil,
      exclusions: removedDates, dateSpecificSupplements: nil)
    await store.markRecurringShiftClean(id: created.id)
    return created.id
  }

  /// Merges the row another device saved, as a pull and a push conflict both do.
  private func mergeServerRepeatingShift(
    _ store: LocalStoreActor, id: String, removedDates: [String]? = nil,
    notes: [String: String]? = nil
  ) async throws -> LocalRecurringShift {
    let updatedAt = Date()
    let row = SyncRecurringShiftRow(
      id: id, user_id: userId, job_id: "job-1", start_time: "09:00", end_time: "17:00",
      repeat_interval_weeks: 1, selected_days: ["1": "2026-05-04"], end_condition: nil,
      exclusions: removedDates, date_specific_pause_windows: nil,
      date_specific_supplements: nil, date_specific_notes: notes,
      updated_at: ISO8601DateFormatter().string(from: updatedAt), revision: 2, deleted_at: nil)
    await store.autoMergeRecurringShift(
      id: id, serverRow: row, serverUpdatedAt: updatedAt, serverRevision: 2,
      serverDeletedAt: nil,
      newSnapshot: RecurringShiftServerSnapshot.from(
        row: row.toRecurringShiftRow(), updatedAt: updatedAt, revision: 2, deletedAt: nil))
    let stored = try await store.recurringShiftCopy(id: id)
    return try XCTUnwrap(stored)
  }

  internal func testDatesRemovedOnTwoDevicesBothStayRemoved() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShift(in: store)

    // This phone removes 11 May before it has seen that another device removed 4 May.
    _ = try await store.addRecurringShiftExclusions(id: id, dates: ["2026-05-11"])
    let merged = try await mergeServerRepeatingShift(store, id: id, removedDates: ["2026-05-04"])

    XCTAssertEqual(merged.decodedExclusions, ["2026-05-04", "2026-05-11"])
    XCTAssertEqual(merged.syncStatus, .dirty)
    XCTAssertEqual(merged.dirtyFieldKeys, [.exclusions])
  }

  internal func testADatePutBackHereStaysWhenAnotherDeviceRemovesAnotherDate() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShift(in: store, removedDates: ["2026-05-04", "2026-05-11"])

    // This phone puts 4 May back. Another device removed 18 May as well.
    _ = try await store.updateRecurringShift(
      id: id, startTime: nil, endTime: nil, repeatIntervalWeeks: nil, selectedDays: nil,
      exclusions: ["2026-05-11"], dateSpecificSupplements: nil)
    let merged = try await mergeServerRepeatingShift(
      store, id: id, removedDates: ["2026-05-04", "2026-05-11", "2026-05-18"])

    XCTAssertEqual(merged.decodedExclusions, ["2026-05-11", "2026-05-18"])
    XCTAssertEqual(merged.dirtyFieldKeys, [.exclusions])
  }

  internal func testARemovedDateTheServerAlreadyHasDoesNotUndoAnotherDevicesDate() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShift(in: store)

    // The push that removed 11 May reached the server, but its response was lost. Another
    // device then removed 4 May.
    _ = try await store.addRecurringShiftExclusions(id: id, dates: ["2026-05-11"])
    let merged = try await mergeServerRepeatingShift(
      store, id: id, removedDates: ["2026-05-04", "2026-05-11"])

    XCTAssertEqual(merged.decodedExclusions, ["2026-05-04", "2026-05-11"])
    XCTAssertEqual(merged.syncStatus, .clean)
    XCTAssertEqual(merged.dirtyFieldKeys, [])
  }

  internal func testADatePutBackAfterALostResponseStaysPutBack() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShift(in: store)

    // The push that removed 11 May reached the server, but its response was lost. The user
    // then put 11 May back, so the list equals the last server row this phone saw.
    _ = try await store.addRecurringShiftExclusions(id: id, dates: ["2026-05-11"])
    _ = try await store.updateRecurringShift(
      id: id, startTime: nil, endTime: nil, repeatIntervalWeeks: nil, selectedDays: nil,
      exclusions: [], dateSpecificSupplements: nil)
    let merged = try await mergeServerRepeatingShift(store, id: id, removedDates: ["2026-05-11"])

    XCTAssertEqual(merged.decodedExclusions, [])
    XCTAssertEqual(merged.dirtyFieldKeys, [.exclusions])
  }

  internal func testNotesOnDifferentDatesFromTwoDevicesBothStay() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShift(in: store)

    _ = try await store.updateRecurringShiftDateSpecificNotes(
      id: id, dateSpecificNotes: ["2026-05-11": "Bring keys"])
    let merged = try await mergeServerRepeatingShift(
      store, id: id, notes: ["2026-05-04": "Leave early"])

    XCTAssertEqual(
      merged.decodedDateSpecificNotes,
      ["2026-05-04": "Leave early", "2026-05-11": "Bring keys"])
    XCTAssertEqual(merged.dirtyFieldKeys, [.dateSpecificNotes])
  }
}

// MARK: - G: the series editor saves only the dates the user put back

extension SyncPushMergeTests {
  /// The editor opens with 4 and 11 May removed. While it is open, a pull brings in 18 May,
  /// removed on another device.
  private func makeRepeatingShiftPulledWhileTheEditorIsOpen(
    in store: LocalStoreActor
  ) async throws -> String {
    let id = try await makeRepeatingShift(in: store, removedDates: ["2026-05-04", "2026-05-11"])
    _ = try await mergeServerRepeatingShift(
      store, id: id, removedDates: ["2026-05-04", "2026-05-11", "2026-05-18"])
    return id
  }

  internal func testADatePutBackInTheSeriesEditorKeepsADateRemovedWhileItWasOpen() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShiftPulledWhileTheEditorIsOpen(in: store)

    _ = try await store.updateRecurringShift(
      id: id, startTime: nil, endTime: nil, repeatIntervalWeeks: nil, selectedDays: nil,
      exclusions: nil, dateSpecificSupplements: nil, restoredDates: ["2026-05-04"])

    let stored = try await store.recurringShiftCopy(id: id)
    let saved = try XCTUnwrap(stored)
    XCTAssertEqual(saved.decodedExclusions, ["2026-05-11", "2026-05-18"])
    XCTAssertEqual(saved.dirtyFieldKeys, [.exclusions])
  }

  internal func testSavingAnotherFieldInTheSeriesEditorLeavesTheRemovedDatesAlone() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShiftPulledWhileTheEditorIsOpen(in: store)

    _ = try await store.updateRecurringShift(
      id: id, startTime: "10:00", endTime: nil, repeatIntervalWeeks: nil, selectedDays: nil,
      exclusions: nil, dateSpecificSupplements: nil)

    let stored = try await store.recurringShiftCopy(id: id)
    let saved = try XCTUnwrap(stored)
    XCTAssertEqual(saved.decodedExclusions, ["2026-05-04", "2026-05-11", "2026-05-18"])
    XCTAssertEqual(saved.dirtyFieldKeys, [.startTime], "The removed dates were not edited")
  }
}

// MARK: - H: each month's goal merges on its own

extension SyncPushMergeTests {
  /// Settings in sync with the server, with a goal for March.
  private func makeSyncedSettings(in store: LocalStoreActor) async throws {
    _ = try await store.createUserSettings(
      userId: userId, monthlyGoalsByMonth: ["2026-03": 32_000])
    await store.markUserSettingsClean(userId: userId)
  }

  private func setGoals(_ goals: [String: Int], in store: LocalStoreActor) async throws {
    _ = try await store.updateUserSettings(
      userId: userId, monthlyGoal: nil, monthlyGoalsByMonth: goals, defaultShiftsView: nil,
      profilePictureUrl: nil, payrollDay: nil, theme: nil, halfTaxMonth: nil, currency: nil,
      defaultStartupTab: nil)
  }

  /// Merges the row another device saved, as a pull and a push conflict both do.
  private func mergeServerSettings(
    _ store: LocalStoreActor, goals: [String: Int]
  ) async throws -> LocalUserSettings {
    let updatedAt = Date()
    let row = SyncUserSettingsRow(
      user_id: userId, created_at: nil,
      updated_at: ISO8601DateFormatter().string(from: updatedAt), last_active: nil,
      monthly_goal: nil, monthly_goals_by_month: goals, default_shifts_view: nil,
      profile_picture_url: nil, payroll_day: nil, theme: "system",
      calendar_content_color_style: nil, show_dashboard_clock_buttons: nil,
      half_tax_month: nil, currency: nil, default_startup_tab: nil, revision: 2)
    await store.autoMergeUserSettings(
      userId: userId, serverRow: row, serverUpdatedAt: updatedAt, serverRevision: 2,
      newSnapshot: UserSettingsServerSnapshot.from(
        row: row.toUserSettings(), updatedAt: updatedAt, revision: 2))
    let stored = try await store.userSettingsCopy(userId: userId)
    return try XCTUnwrap(stored)
  }

  internal func testGoalsSetForDifferentMonthsOnTwoDevicesBothStay() async throws {
    let store = try makeStoreActor()
    try await makeSyncedSettings(in: store)

    // This phone sets April before it has seen that another device set May.
    try await setGoals(["2026-03": 32_000, "2026-04": 35_000], in: store)
    let merged = try await mergeServerSettings(
      store, goals: ["2026-03": 32_000, "2026-05": 40_000])

    XCTAssertEqual(
      merged.monthlyGoalsByMonth, ["2026-03": 32_000, "2026-04": 35_000, "2026-05": 40_000])
    XCTAssertEqual(merged.syncStatus, .dirty)
    XCTAssertEqual(merged.dirtyFieldKeys, [.monthlyGoalsByMonth])
  }

  internal func testAGoalRemovedHereStaysRemovedWhenAnotherDeviceSetsAnotherMonth() async throws {
    let store = try makeStoreActor()
    try await makeSyncedSettings(in: store)

    try await setGoals([:], in: store)
    let merged = try await mergeServerSettings(
      store, goals: ["2026-03": 32_000, "2026-05": 40_000])

    XCTAssertEqual(merged.monthlyGoalsByMonth, ["2026-05": 40_000])
    XCTAssertEqual(merged.dirtyFieldKeys, [.monthlyGoalsByMonth])
  }

  internal func testTheSameGoalSetOnTwoDevicesIsNoLongerUnsent() async throws {
    let store = try makeStoreActor()
    try await makeSyncedSettings(in: store)

    try await setGoals(["2026-03": 32_000, "2026-04": 35_000], in: store)
    let merged = try await mergeServerSettings(
      store, goals: ["2026-03": 32_000, "2026-04": 35_000])

    XCTAssertEqual(merged.monthlyGoalsByMonth, ["2026-03": 32_000, "2026-04": 35_000])
    XCTAssertEqual(merged.syncStatus, .clean)
  }
}

// MARK: - I: new shifts are created in batches

/// The server side of `userShifts:insert` and `userShifts:insertMany`, with its rollback of a
/// batch that holds a refused row.
private actor FakeShiftServer {
  private(set) var requests = 0
  private(set) var rows: [String: SyncShiftRow] = [:]
  private let rejectedIds: Set<String>
  private let batchError: ConvexAPI.Failure?
  private let beforeReply: @Sendable () async throws -> Void

  init(
    rejectedIds: Set<String> = [],
    batchError: ConvexAPI.Failure? = nil,
    beforeReply: @escaping @Sendable () async throws -> Void = {}
  ) {
    self.rejectedIds = rejectedIds
    self.batchError = batchError
    self.beforeReply = beforeReply
  }

  nonisolated var inserts: UserShiftInserts {
    UserShiftInserts(
      one: { _, row in
        let outcomes = try await self.insert([row], isBatch: false)
        return try XCTUnwrap(outcomes.first)
      },
      many: { _, rows in try await self.insert(rows, isBatch: true) })
  }

  func insert(
    _ sent: [[String: AnyJSON]], isBatch: Bool
  ) async throws -> [UserShiftInserts.Outcome] {
    requests += 1
    if isBatch, let batchError { throw batchError }
    var saved = rows
    var outcomes: [UserShiftInserts.Outcome] = []
    for columns in sent {
      var columns = columns
      columns["updated_at"] = .string("2026-03-01T12:00:00.000Z")
      columns["revision"] = .integer(saved.count + 1)
      let row = try JSONDecoder().decode(
        SyncShiftRow.self, from: JSONEncoder().encode(AnyJSON.object(columns)))
      if rejectedIds.contains(row.id) {
        throw ConvexAPI.Failure.server(code: "job_not_available", message: "rejected")
      }
      if let existing = saved[row.id] {
        outcomes.append(.exists(existing))
      } else {
        saved[row.id] = row
        outcomes.append(.ok(row))
      }
    }
    rows = saved
    try await beforeReply()
    return outcomes
  }
}

extension SyncPushMergeTests {

  private func makeNewShifts(_ count: Int, in store: LocalStoreActor) async throws {
    for number in 0..<count {
      _ = try await store.createUserShift(
        id: "new-\(number)", userId: userId, jobId: "job-1",
        shiftDate: Date.fromDateAndTime("2026-03-02", time: "00:00") ?? Date(),
        startTime: "09:00", endTime: "17:00", customSupplements: nil)
    }
  }

  private func push(
    _ store: LocalStoreActor, to server: FakeShiftServer
  ) async throws -> TablePushResult {
    try await SyncCoordinator().pushUserShifts(
      userId: userId, storeActor: store, inserts: server.inserts)
  }

  /// One request per shift can't save a whole imported schedule before the sync times out.
  internal func testNewShiftsAreAllSavedInFewRequests() async throws {
    for (count, expectedRequests) in [(1, 1), (2, 1), (50, 1), (319, 7)] {
      let store = try makeStoreActor()
      try await makeNewShifts(count, in: store)
      let server = FakeShiftServer()

      let result = try await push(store, to: server)

      XCTAssertEqual(result.rowsPushed, count)
      let hasDirty = try await store.hasDirtyUserShifts(userId: userId)
      XCTAssertFalse(hasDirty, "\(count) shifts")
      let saved = await server.rows.count
      XCTAssertEqual(saved, count)
      let requests = await server.requests
      XCTAssertEqual(requests, expectedRequests, "\(count) shifts")
    }
  }

  internal func testARefusedShiftIsTheOnlyOneNotSaved() async throws {
    let store = try makeStoreActor()
    try await makeNewShifts(319, in: store)
    let server = FakeShiftServer(rejectedIds: ["new-60"])

    let result = try await push(store, to: server)

    XCTAssertEqual(result.rowsPushed, 318)
    XCTAssertEqual(result.newConflicts, 1)
    let unsent = try await store.dirtyUserShiftCopies(userId: userId)
    XCTAssertEqual(unsent.map(\.id), ["new-60"])
    XCTAssertEqual(unsent.first?.syncStatus, .conflict)
    // The batch of 50 that held it was sent again one by one.
    let requests = await server.requests
    XCTAssertLessThanOrEqual(requests, 57)
  }

  internal func testShiftsAlreadyOnTheServerAfterALostReplySettle() async throws {
    let store = try makeStoreActor()
    try await makeNewShifts(3, in: store)
    let server = FakeShiftServer()
    // An earlier insert of the first shift was saved, but its reply never arrived.
    _ = try await server.insert(
      [
        [
          "id": .string("new-0"), "user_id": .string(userId), "job_id": .string("job-1"),
          "shift_date": .string("2026-03-02"), "start_time": .string("09:00"),
          "end_time": .string("17:00"),
        ]
      ], isBatch: false)

    let result = try await push(store, to: server)

    XCTAssertEqual(result.newConflicts, 0)
    XCTAssertEqual(result.failedRows, 0)
    let unsent = try await store.dirtyUserShiftCopies(userId: userId)
    XCTAssertEqual(unsent.map(\.id), [])
    let storedRecord = try await store.userShiftCopy(id: "new-0")
    XCTAssertEqual(try XCTUnwrap(storedRecord).serverRevision, 1)
  }

  internal func testAnEditMadeWhileABatchIsSentStaysPending() async throws {
    let store = try makeStoreActor()
    try await makeNewShifts(3, in: store)
    let server = FakeShiftServer(beforeReply: {
      _ = try await store.updateUserShift(
        id: "new-1", shiftDate: nil, startTime: "10:00", endTime: nil)
    })

    _ = try await push(store, to: server)

    let unsent = try await store.dirtyUserShiftCopies(userId: userId)
    XCTAssertEqual(unsent.map(\.id), ["new-1"])
    let edited = try XCTUnwrap(unsent.first)
    XCTAssertEqual(edited.startTime, "10:00")
    XCTAssertEqual(edited.dirtyFieldKeys, [.startTime])
    XCTAssertGreaterThan(edited.serverRevision, 0, "The next push must update, not insert again")
  }

  internal func testABatchOverAServerLimitIsSentOneByOne() async throws {
    let store = try makeStoreActor()
    try await makeNewShifts(3, in: store)
    let server = FakeShiftServer(batchError: .server(code: nil, message: "Server Error"))

    let result = try await push(store, to: server)

    XCTAssertEqual(result.rowsPushed, 3)
    let hasDirty = try await store.hasDirtyUserShifts(userId: userId)
    XCTAssertFalse(hasDirty)
  }

  internal func testABatchForAnotherAccountOrWithoutAConnectionLeavesEveryShiftQueued()
    async throws
  {
    let failures: [ConvexAPI.Failure] = [
      .server(code: "wrong_user", message: "Wrong user"), .notSignedIn, .badResponse(status: 502),
    ]
    for failure in failures {
      let store = try makeStoreActor()
      try await makeNewShifts(3, in: store)
      let server = FakeShiftServer(batchError: failure)

      do {
        _ = try await push(store, to: server)
        XCTFail("\(failure) must stop the push")
      } catch {
        XCTAssertFalse(SyncCoordinator.canPushOneByOne(after: error))
      }

      let unsent = try await store.dirtyUserShiftCopies(userId: userId)
      XCTAssertEqual(unsent.map(\.syncStatus), [.dirty, .dirty, .dirty])
      let saved = await server.rows.count
      XCTAssertEqual(saved, 0)
    }
  }
}
