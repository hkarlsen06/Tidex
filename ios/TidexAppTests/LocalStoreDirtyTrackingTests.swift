import SwiftData
import XCTest

@testable import Tidex

@MainActor
internal final class LocalStoreDirtyTrackingTests: XCTestCase {
  private let userId: String = "user-1"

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
      // resetAllData deletes every model, and iOS 26 throws an exception for a model the
      // container lacks.
      LocalPendingFriendComposerDraft.self,
      LocalThread.self,
      LocalThreadState.self,
      LocalThreadFeedPlacement.self,
      LocalMessage.self,
      LocalMessageAttachment.self,
      LocalMessageReaction.self,
      LocalFriendMessagingSyncState.self,
    ])

    let configuration = ModelConfiguration(
      schema: schema,
      isStoredInMemoryOnly: true,
      allowsSave: true
    )

    let container = try ModelContainer(for: schema, configurations: [configuration])
    return LocalStoreActor(modelContainer: container)
  }

  private func makeDate(_ date: String, _ time: String = "00:00") -> Date {
    Date.fromDateAndTime(date, time: time) ?? Date()
  }

  internal func testCreateUserShiftMarksAllFieldsDirty() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-1",
      userId: userId,
      jobId: "job-1",
      shiftDate: makeDate("2026-03-02"),
      startTime: "09:00",
      endTime: "17:00",
      customSupplements: nil
    )

    let localRecord = try await store.userShiftCopy(id: "shift-1")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set(UserShiftField.allCases))
  }

  internal func testUpdateUserShiftTracksOnlyChangedFieldsAfterClean() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-2",
      userId: userId,
      jobId: "job-1",
      shiftDate: makeDate("2026-03-02"),
      startTime: "09:00",
      endTime: "17:00",
      customSupplements: nil
    )

    await store.markShiftClean(id: "shift-2")
    try await store.save()

    _ = try await store.updateUserShift(
      id: "shift-2",
      jobId: nil,
      shiftDate: nil,
      startTime: "10:00",
      endTime: nil
    )

    let localRecord = try await store.userShiftCopy(id: "shift-2")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.startTime, "10:00")
    XCTAssertEqual(local.dirtyFieldKeys, Set([.startTime]))
  }

  internal func testResettingSupplementsClearsTheShiftsOwnAndSendsTheChange() async throws {
    let store = try makeStoreActor()
    let own = CustomSupplementsData(rules: [
      CustomSupplementRule(from: "18:00", to: "21:00", rate: 50, percent: nil, isCustom: true)
    ])
    _ = try await store.createUserShift(
      id: "shift-reset", userId: userId, jobId: "job-1", shiftDate: makeDate("2026-03-02"),
      startTime: "13:00", endTime: "21:00", customSupplements: own)
    await store.markShiftClean(id: "shift-reset")
    try await store.save()

    let untouched = try await store.updateUserShift(
      id: "shift-reset", shiftDate: nil, startTime: "12:00", endTime: nil)
    let reset = try await store.updateUserShift(
      id: "shift-reset", shiftDate: nil, startTime: nil, endTime: nil, supplements: .changed(nil))

    XCTAssertEqual(untouched.custom_supplements, own)
    XCTAssertNil(reset.custom_supplements)
    let copy = try await store.userShiftCopy(id: "shift-reset")
    XCTAssertEqual(try XCTUnwrap(copy).dirtyFieldKeys, [.startTime, .customSupplements])
  }

  internal func testUpdateUserShiftCustomPauseWindowsMarksOnlyPauseFieldDirty() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-pause-1",
      userId: userId,
      jobId: "job-1",
      shiftDate: makeDate("2026-03-02"),
      startTime: "09:00",
      endTime: "17:00",
      customSupplements: nil
    )

    await store.markShiftClean(id: "shift-pause-1")
    try await store.save()

    _ = try await store.updateUserShiftCustomPauseWindows(
      id: "shift-pause-1",
      customPauseWindows: CustomPauseWindows(windows: [
        PauseWindow(start: "12:00", end: "12:30")
      ])
    )

    let localRecord = try await store.userShiftCopy(id: "shift-pause-1")
    let local = try XCTUnwrap(localRecord)

    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set([.customPauseWindows]))
    XCTAssertEqual(
      local.decodedCustomPauseWindows,
      CustomPauseWindows(
        windows: [PauseWindow(start: "12:00", end: "12:30")]
      )
    )
  }

  internal func testResolveStoredShiftConflictKeepServerOverwritesLocal() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-4",
      userId: userId,
      jobId: "job-local",
      shiftDate: makeDate("2026-03-02"),
      startTime: "08:00",
      endTime: "16:00",
      customSupplements: nil
    )

    let serverUpdatedAt = makeDate("2026-03-04", "14:00")
    let serverSnapshot = UserShiftServerSnapshot.from(
      jobId: "job-server",
      shiftDate: "2026-03-10",
      startTime: "12:00",
      endTime: "20:00",
      note: "Server note",
      customPauseWindows: nil,
      customSupplements: CustomSupplementsData(
        rules: [
          CustomSupplementRule(from: "18:00", to: "20:00", rate: 40, percent: nil, isCustom: true)
        ]
      ),
      updatedAt: serverUpdatedAt,
      revision: 7,
      deletedAt: nil
    )

    await store.markShiftConflict(id: "shift-4", serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredShiftConflictKeepServer(id: "shift-4")

    let localRecord = try await store.userShiftCopy(id: "shift-4")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .clean)
    XCTAssertEqual(local.jobId, "job-server")
    XCTAssertEqual(local.shiftDateString, "2026-03-10")
    XCTAssertEqual(local.startTime, "12:00")
    XCTAssertEqual(local.endTime, "20:00")
    XCTAssertEqual(local.note, "Server note")
    XCTAssertEqual(local.serverRevision, 7)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
    XCTAssertEqual(local.dirtyFieldKeys.isEmpty, true)

    let syncedSnapshot = try XCTUnwrap(
      UserShiftServerSnapshot.decode(from: local.lastSyncedSnapshot)
    )
    XCTAssertEqual(syncedSnapshot, serverSnapshot)
  }

  internal func testResolveStoredShiftConflictKeepLocalKeepsLocalValuesAndUpdatesServerMetadata()
    async throws
  {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-5",
      userId: userId,
      jobId: "job-local",
      shiftDate: makeDate("2026-03-02"),
      startTime: "08:00",
      endTime: "16:00",
      customSupplements: nil
    )

    await store.markShiftClean(id: "shift-5")
    try await store.save()

    _ = try await store.updateUserShift(
      id: "shift-5",
      jobId: nil,
      shiftDate: nil,
      startTime: "09:30",
      endTime: nil
    )

    let serverUpdatedAt = makeDate("2026-03-04", "16:00")
    let serverSnapshot = UserShiftServerSnapshot.from(
      jobId: "job-server",
      shiftDate: "2026-03-02",
      startTime: "07:00",
      endTime: "15:00",
      note: "Server note",
      customPauseWindows: nil,
      customSupplements: nil,
      updatedAt: serverUpdatedAt,
      revision: 9,
      deletedAt: nil
    )

    await store.markShiftConflict(id: "shift-5", serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredShiftConflictKeepLocal(id: "shift-5")

    let localRecord = try await store.userShiftCopy(id: "shift-5")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.startTime, "09:30")
    XCTAssertNil(local.note)
    XCTAssertEqual(local.serverRevision, 9)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
  }

  internal func testUpdateUserShiftNoteMarksOnlyNoteDirty() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-note-1",
      userId: userId,
      jobId: "job-1",
      shiftDate: makeDate("2026-03-02"),
      startTime: "09:00",
      endTime: "17:00",
      note: nil,
      customSupplements: nil
    )

    await store.markShiftClean(id: "shift-note-1")
    try await store.save()

    _ = try await store.updateUserShift(
      id: "shift-note-1",
      jobId: nil,
      shiftDate: nil,
      startTime: nil,
      endTime: nil,
      note: " Dentist ",
      noteWasEdited: true
    )

    let localRecord = try await store.userShiftCopy(id: "shift-note-1")
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.note, "Dentist")
    XCTAssertEqual(local.dirtyFieldKeys, Set([.note]))
  }

  internal func testUpdateUserShiftNoteCanBeClearedExplicitly() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserShift(
      id: "shift-note-2",
      userId: userId,
      jobId: "job-1",
      shiftDate: makeDate("2026-03-02"),
      startTime: "09:00",
      endTime: "17:00",
      note: "Trip",
      customSupplements: nil
    )

    await store.markShiftClean(id: "shift-note-2")
    try await store.save()

    _ = try await store.updateUserShift(
      id: "shift-note-2",
      jobId: nil,
      shiftDate: nil,
      startTime: nil,
      endTime: nil,
      note: "   ",
      noteWasEdited: true
    )

    let localRecord = try await store.userShiftCopy(id: "shift-note-2")
    let local = try XCTUnwrap(localRecord)
    XCTAssertNil(local.note)
    XCTAssertEqual(local.dirtyFieldKeys, Set([.note]))
  }

  internal func testAddRecurringShiftExclusionsAddsMultipleDatesInSingleMutation() async throws {
    let store = try makeStoreActor()

    let created = try await store.createRecurringShift(
      userId: userId,
      jobId: "job-1",
      startTime: "09:00",
      endTime: "17:00",
      repeatIntervalWeeks: 1,
      selectedDays: ["1": "2026-03-02"],
      endCondition: nil,
      exclusions: ["2026-03-09"],
      dateSpecificPauseWindows: nil,
      dateSpecificSupplements: nil,
      dateSpecificNotes: nil
    )

    await store.markRecurringShiftClean(id: created.id)
    try await store.save()

    let addedCount = try await store.addRecurringShiftExclusions(
      id: created.id,
      dates: ["2026-03-16", "2026-03-23", "2026-03-16"]
    )

    let localRecord = try await store.recurringShiftCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(addedCount, 2)
    XCTAssertEqual(local.decodedExclusions, ["2026-03-09", "2026-03-16", "2026-03-23"])
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set([.exclusions]))
  }

  internal func testUpdateRecurringShiftEndConditionPreservesOverrides() async throws {
    let store = try makeStoreActor()
    let supplements = [
      "2026-03-16": CustomSupplementsData(
        rules: [
          CustomSupplementRule(
            from: "18:00",
            to: "22:00",
            rate: 45,
            percent: nil,
            isCustom: true
          )
        ]
      )
    ]
    let notes = ["2026-03-16": "Late shift"]

    let created = try await store.createRecurringShift(
      userId: userId,
      jobId: "job-1",
      startTime: "09:00",
      endTime: "17:00",
      repeatIntervalWeeks: 1,
      selectedDays: ["1": "2026-03-02"],
      endCondition: nil,
      exclusions: ["2026-03-09"],
      dateSpecificPauseWindows: nil,
      dateSpecificSupplements: supplements,
      dateSpecificNotes: notes
    )

    await store.markRecurringShiftClean(id: created.id)
    try await store.save()

    _ = try await store.updateRecurringShift(
      id: created.id,
      jobId: nil,
      startTime: nil,
      endTime: nil,
      repeatIntervalWeeks: nil,
      selectedDays: nil,
      endCondition: .changed(.endDate(date: "2026-03-16")),
      exclusions: nil,
      dateSpecificSupplements: nil
    )

    let localRecord = try await store.recurringShiftCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.decodedEndCondition, .endDate(date: "2026-03-16"))
    XCTAssertEqual(local.decodedExclusions, ["2026-03-09"])
    XCTAssertEqual(local.decodedDateSpecificSupplements, supplements)
    XCTAssertEqual(local.decodedDateSpecificNotes, notes)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set([.endCondition]))
    XCTAssertNil(local.serverDeletedAt)

    let endless = try await store.updateRecurringShift(
      id: created.id, startTime: nil, endTime: nil, repeatIntervalWeeks: nil, selectedDays: nil,
      endCondition: .changed(nil), exclusions: nil, dateSpecificSupplements: nil)
    XCTAssertNil(endless.end_condition)
  }

  internal func testUpdateRecurringShiftDateSpecificNotesMarksOnlyNoteFieldDirty() async throws {
    let store = try makeStoreActor()

    let created = try await store.createRecurringShift(
      userId: userId,
      jobId: "job-1",
      startTime: "09:00",
      endTime: "17:00",
      repeatIntervalWeeks: 1,
      selectedDays: ["1": "2026-03-02"],
      endCondition: nil,
      exclusions: nil,
      dateSpecificPauseWindows: nil,
      dateSpecificSupplements: nil,
      dateSpecificNotes: nil
    )

    await store.markRecurringShiftClean(id: created.id)
    try await store.save()

    _ = try await store.updateRecurringShiftDateSpecificNotes(
      id: created.id,
      dateSpecificNotes: ["2026-03-09": " Swap shift "]
    )

    let localRecord = try await store.recurringShiftCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.decodedDateSpecificNotes, ["2026-03-09": "Swap shift"])
    XCTAssertEqual(local.dirtyFieldKeys, Set([.dateSpecificNotes]))
  }

  internal func testUpdateRecurringShiftDateSpecificNotesCanRemoveOnlyTargetedDate() async throws {
    let store = try makeStoreActor()

    let created = try await store.createRecurringShift(
      userId: userId,
      jobId: "job-1",
      startTime: "09:00",
      endTime: "17:00",
      repeatIntervalWeeks: 1,
      selectedDays: ["1": "2026-03-02"],
      endCondition: nil,
      exclusions: nil,
      dateSpecificPauseWindows: nil,
      dateSpecificSupplements: nil,
      dateSpecificNotes: [
        "2026-03-09": "Swap shift",
        "2026-03-16": "Leave early",
      ]
    )

    await store.markRecurringShiftClean(id: created.id)
    try await store.save()

    _ = try await store.updateRecurringShiftDateSpecificNotes(
      id: created.id,
      dateSpecificNotes: ["2026-03-16": "Leave early"]
    )

    let localRecord = try await store.recurringShiftCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.decodedDateSpecificNotes, ["2026-03-16": "Leave early"])
    XCTAssertEqual(local.dirtyFieldKeys, Set([.dateSpecificNotes]))
  }

  internal func testCreateEventMarksAllFieldsDirty() async throws {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-1",
      userId: userId,
      startDate: makeDate("2026-03-02"),
      endDate: makeDate("2026-03-02"),
      isAllDay: false,
      startTime: "09:00",
      endTime: "11:00",
      note: "Doctor",
      notificationMinutesArray: [60, 300]
    )

    let localRecord = try await store.eventCopy(id: "event-1")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set(EventField.allCases))
    XCTAssertEqual(local.notificationMinutesArray, [300, 60])
    XCTAssertNil(local.notificationAnchorTime)
  }

  internal func testUpdateEventTracksOnlyChangedFieldsAfterClean() async throws {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-2",
      userId: userId,
      startDate: makeDate("2026-03-02"),
      endDate: makeDate("2026-03-02"),
      isAllDay: false,
      startTime: "09:00",
      endTime: "11:00",
      note: "Doctor"
    )

    await store.markEventClean(id: "event-2")
    try await store.save()

    _ = try await store.updateEvent(
      id: "event-2",
      startDate: nil,
      endDate: nil,
      isAllDay: nil,
      startTime: "10:00",
      endTime: "12:00",
      note: " Dentist "
    )

    let localRecord = try await store.eventCopy(id: "event-2")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.startTime, "10:00")
    XCTAssertEqual(local.endTime, "12:00")
    XCTAssertEqual(local.note, "Dentist")
    XCTAssertEqual(local.dirtyFieldKeys, Set([.startTime, .endTime, .note]))
  }

  internal func testUpdateEventTracksReminderFieldsAfterClean() async throws {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-2b",
      userId: userId,
      startDate: makeDate("2026-03-02"),
      endDate: makeDate("2026-03-04"),
      isAllDay: true,
      startTime: nil,
      endTime: nil,
      note: "Trip"
    )

    await store.markEventClean(id: "event-2b")
    try await store.save()

    _ = try await store.updateEvent(
      id: "event-2b",
      startDate: nil,
      endDate: nil,
      isAllDay: true,
      startTime: nil,
      endTime: nil,
      note: nil,
      notificationMinutesArray: [15, 120],
      notificationAnchorTime: "09:30"
    )

    let localRecord = try await store.eventCopy(id: "event-2b")
    let local = try XCTUnwrap(localRecord)

    XCTAssertEqual(local.notificationMinutesArray, [120, 15])
    XCTAssertEqual(local.notificationAnchorTime, "09:30")
    XCTAssertEqual(
      local.dirtyFieldKeys,
      Set([
        .notificationMinutesArray,
        .notificationAnchorTime,
      ])
    )
  }

  internal func testMarkEventPendingDeleteSetsPendingDeleteStatus() async throws {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-3",
      userId: userId,
      startDate: makeDate("2026-03-04"),
      endDate: makeDate("2026-03-06"),
      isAllDay: true,
      startTime: nil,
      endTime: nil,
      note: "Trip"
    )

    _ = try await store.markEventPendingDelete(id: "event-3")

    let localRecord = try await store.eventCopy(id: "event-3")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .pendingDelete)
  }

  internal func testResolveStoredEventConflictKeepServerOverwritesLocal() async throws {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-4",
      userId: userId,
      startDate: makeDate("2026-03-02"),
      endDate: makeDate("2026-03-02"),
      isAllDay: false,
      startTime: "09:00",
      endTime: "11:00",
      note: "Doctor"
    )

    let serverUpdatedAt = makeDate("2026-03-04", "14:00")
    let serverSnapshot = EventServerSnapshot.from(
      eventRow: EventRow(
        id: "event-4",
        user_id: userId,
        start_date: "2026-03-05",
        end_date: "2026-03-07",
        is_all_day: true,
        start_time: nil,
        end_time: nil,
        note: "Conference",
        notification_minutes_array: [120],
        notification_anchor_time: "08:30"
      ),
      updatedAt: serverUpdatedAt,
      revision: 7,
      deletedAt: nil
    )

    await store.markEventConflict(id: "event-4", serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredEventConflictKeepServer(id: "event-4")

    let localRecord = try await store.eventCopy(id: "event-4")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .clean)
    XCTAssertEqual(local.startDateString, "2026-03-05")
    XCTAssertEqual(local.endDateString, "2026-03-07")
    XCTAssertEqual(local.isAllDay, true)
    XCTAssertNil(local.startTime)
    XCTAssertNil(local.endTime)
    XCTAssertEqual(local.note, "Conference")
    XCTAssertEqual(local.notificationMinutesArray, [120])
    XCTAssertEqual(local.notificationAnchorTime, "08:30")
    XCTAssertEqual(local.serverRevision, 7)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
    XCTAssertEqual(local.dirtyFieldKeys.isEmpty, true)

    let syncedSnapshot = try XCTUnwrap(
      EventServerSnapshot.decode(from: local.lastSyncedSnapshot))
    XCTAssertEqual(syncedSnapshot, serverSnapshot)
  }

  internal func testResolveStoredEventConflictKeepLocalKeepsLocalValuesAndUpdatesServerMetadata()
    async throws
  {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-5",
      userId: userId,
      startDate: makeDate("2026-03-02"),
      endDate: makeDate("2026-03-02"),
      isAllDay: false,
      startTime: "09:00",
      endTime: "11:00",
      note: "Doctor"
    )

    await store.markEventClean(id: "event-5")
    try await store.save()

    _ = try await store.updateEvent(
      id: "event-5",
      startDate: nil,
      endDate: nil,
      isAllDay: nil,
      startTime: "10:30",
      endTime: "12:00",
      note: nil
    )

    let serverUpdatedAt = makeDate("2026-03-04", "16:00")
    let serverSnapshot = EventServerSnapshot.from(
      eventRow: EventRow(
        id: "event-5",
        user_id: userId,
        start_date: "2026-03-02",
        end_date: "2026-03-02",
        is_all_day: false,
        start_time: "08:00",
        end_time: "10:00",
        note: "Server note",
        notification_minutes_array: [30],
        notification_anchor_time: nil
      ),
      updatedAt: serverUpdatedAt,
      revision: 9,
      deletedAt: nil
    )

    await store.markEventConflict(id: "event-5", serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredEventConflictKeepLocal(id: "event-5")

    let localRecord = try await store.eventCopy(id: "event-5")

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.startTime, "10:30")
    XCTAssertEqual(local.endTime, "12:00")
    XCTAssertEqual(local.serverRevision, 9)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
  }

  internal func testFetchEventsReturnsTimedAndCoveredAllDayEvents() async throws {
    let store = try makeStoreActor()

    _ = try await store.createEvent(
      id: "event-6",
      userId: userId,
      startDate: makeDate("2026-03-10"),
      endDate: makeDate("2026-03-10"),
      isAllDay: false,
      startTime: "12:00",
      endTime: "13:00",
      note: "Lunch"
    )

    _ = try await store.createEvent(
      id: "event-7",
      userId: userId,
      startDate: makeDate("2026-03-08"),
      endDate: makeDate("2026-03-12"),
      isAllDay: true,
      startTime: nil,
      endTime: nil,
      note: "Vacation"
    )

    let events = await store.fetchEvents(
      userId: userId,
      startDate: makeDate("2026-03-10"),
      endDate: makeDate("2026-03-10", "23:59")
    )

    XCTAssertEqual(events.map(\.id), ["event-7", "event-6"])
  }

  internal func testCreateJobMarksAllFieldsDirty() async throws {
    let store = try makeStoreActor()

    let created = try await store.createJob(
      userId: userId,
      name: "Store",
      color: "#00AA00",
      currency: "kr",
      isDefault: true,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: 12,
      monthlyGoal: 30_000
    )

    let localRecord = try await store.jobCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set(JobField.allCases))
  }

  internal func testCreateJobDoesNotCreateBaselineSnapshot() async throws {
    let store = try makeStoreActor()

    _ = try await store.createJob(
      userId: userId,
      name: "Store",
      color: "#00AA00",
      currency: "kr",
      isDefault: true,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: 12,
      monthlyGoal: 30_000
    )

    let snapshots = try await store.allWageSnapshotCopies(userId: userId)

    XCTAssertEqual(snapshots.isEmpty, true)
  }

  internal func testCreateJobWithPayPeriodSurvivesToJob() async throws {
    let store = try makeStoreActor()
    let payPeriod = PayPeriod.monthly(startDay: 16, payoutMonthOffset: 0)

    let created = try await store.createJob(
      userId: userId,
      name: "Store",
      color: "#00AA00",
      currency: "kr",
      isDefault: true,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: 12,
      payPeriod: payPeriod,
      monthlyGoal: 30_000
    )

    XCTAssertEqual(created.pay_period, payPeriod)

    let localRecord = try await store.jobCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.toJob().pay_period, payPeriod)
  }

  internal func testUpdateJobPaySettingsMarksOnlyPayPeriodDirtyAfterClean() async throws {
    let store = try makeStoreActor()

    let created = try await store.createJob(
      userId: userId,
      name: "Store",
      color: nil,
      currency: "kr",
      isDefault: false,
      sortOrder: 0,
      payrollDay: nil,
      halfTaxMonth: nil,
      monthlyGoal: nil
    )

    await store.markJobClean(id: created.id)
    try await store.save()

    let newPayPeriod = PayPeriod.biweekly(anchorEnd: "2026-09-13", payoutDelayDays: 5)
    _ = try await store.updateJobPaySettings(
      id: created.id,
      payrollDay: nil,
      halfTaxMonth: nil,
      monthlyGoal: nil,
      payPeriod: newPayPeriod
    )

    let localRecord = try await store.jobCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, [.payPeriod, .payPeriodHistory])
    XCTAssertEqual(local.toJob().pay_period, newPayPeriod)
    XCTAssertNil(local.toJob().payroll_day)
  }

  internal func testUpdateJobPaySettingsSyncsANewPaydayWithItsHistory() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
      payrollDay: 10, halfTaxMonth: nil, monthlyGoal: nil)
    await store.markJobClean(id: created.id)
    try await store.save()

    _ = try await store.updateJobPaySettings(
      id: created.id, payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil, payPeriod: nil)

    let localRecord = try await store.jobCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.dirtyFieldKeys, [.payrollDay, .paydayHistory])
    XCTAssertEqual(local.toJob().payroll_day, 20)
  }

  internal func testUpdateJobPaydaySavesPaydayAndHistoryTogether() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
      payrollDay: 10, halfTaxMonth: nil, monthlyGoal: nil)
    await store.markJobClean(id: created.id)
    try await store.save()

    let timeline = PaydayTimeline(payrollDay: 10, history: [])
      .changingPayday(
        to: 20, fromFirstWindowOnOrAfter: "2026-10-01", periods: .always(.calendarMonth))
    let updated = try await store.updateJobPayday(id: created.id, timeline: timeline)

    let localRecord = try await store.jobCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, [.payrollDay, .paydayHistory])
    XCTAssertEqual(updated.payroll_day, 20)
    XCTAssertEqual(
      updated.payday_history, [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)])
    XCTAssertEqual(
      PayoutSchedule(job: updated, fallbackPayrollDay: 1).payoutDate(for: "2026-09-15"),
      "2026-10-10")
  }

  /// Another device corrects January to March from the 5th to the 7th while a payday sheet is open.
  internal func testAPaydaySheetLeftOpenKeepsAnotherDevicesCorrection() async throws {
    let opened = PaydayTimeline(
      payrollDay: 20,
      history: [
        PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5),
        PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 10),
      ])
    let corrected = opened.correctingPayday(to: 7, forWindowEnding: "2026-03-31")
    let periods = PayPeriodTimeline.always(.calendarMonth)
    let april = try XCTUnwrap(opened.changes(periods: periods).first)
    var newPayday = PaydayChangeDraft(current: opened, periods: periods, today: "2026-11-10")
    newPayday.newDay = 25
    var correction = PaydayChangeDraft(
      current: opened, periods: periods, today: "2026-11-10", editing: april)
    correction.newDay = 12

    let store = try makeStoreActor()
    for (draft, day, history) in [
      (
        newPayday, 25,
        corrected.history + [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 20)]
      ),
      (
        correction, 20,
        [corrected.history[0], PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 12)]
      ),
    ] {
      let job = try await store.createJob(
        userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
        payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
      _ = try await store.updateJobPayday(id: job.id, timeline: corrected)

      let saved = try await store.editJobPayday(
        id: job.id, fallbackPayrollDay: 15, edit: draft.edit)

      XCTAssertEqual(
        PaydayTimeline(job: saved, fallbackPayrollDay: 15),
        PaydayTimeline(payrollDay: day, history: history))
    }
  }

  /// The other device already set the new payday and a later one, which the sheet never showed.
  internal func testAPaydayAnotherDeviceAlreadySetLeavesItsLaterPaydays() throws {
    let periods = PayPeriodTimeline.always(.calendarMonth)
    var draft = PaydayChangeDraft(
      current: PaydayTimeline(payrollDay: 20, history: []), periods: periods, today: "2026-11-10")
    draft.newDay = 25
    let saved = PaydayTimeline(
      payrollDay: 10,
      history: [
        PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 20),
        PaydayChange(lastWindowEnd: "2026-10-31", payrollDay: 25),
      ])

    XCTAssertEqual(
      draft.edit(
        PayoutSchedule(
          periods: periods, payrollDay: saved.payrollDay, paydayHistory: saved.history)),
      saved)
  }

  /// The payout sheet edits an adjustment from the 5th on a payout paid on the 15th, tax off.
  internal func testEditingAnAdjustmentsAmountChangesNothingElse() async throws {
    let store = try makeStoreActor()
    let created = try await store.createPayrollAdjustment(
      userId: userId, jobId: "job-1", amount: 1_000, currency: "€", category: .bonus,
      taxTreatment: .grossTaxable, description: "Bonus", note: nil, earnedFromDate: nil,
      earnedToDate: nil, payoutDate: makeDate("2026-10-05"))
    await store.markPayrollAdjustmentClean(id: created.id)
    let context = PayrollAdjustmentFormContext(
      breakdown: PayrollCardJobBreakdown(
        id: "job-1", title: "Store", colorHex: nil, currency: "kr", basePay: 0, supplementPay: 0,
        supplementBreakdowns: [], postDeductions: 0, postDeductionParts: [],
        payoutDate: makeDate("2026-10-15"), gross: 0, net: nil, tax: nil, taxEnabled: false,
        adjustments: [created]),
      jobOptions: [], adjustment: created)

    let edited = try await store.updatePayrollAdjustment(
      id: created.id, jobId: created.job_id, amount: 1_200, currency: context.savedCurrency,
      category: created.category,
      taxTreatment: context.savedTaxTreatment(created.tax_treatment),
      description: created.description, note: nil, earnedFromDate: nil, earnedToDate: nil,
      payoutDate: context.savedPayoutDate)

    XCTAssertEqual(edited.payout_date, "2026-10-05")
    XCTAssertEqual(edited.tax_treatment, .grossTaxable)
    XCTAssertEqual(edited.currency, "€")
    let copies = try await store.allPayrollAdjustmentCopies(userId: userId)
    XCTAssertEqual(copies.first?.dirtyFieldKeys, [.amount])
  }

  internal func testChangeJobPayPeriodSavesThePeriodAndItsHistoryTogether() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
      payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
    await store.markJobClean(id: created.id)
    try await store.save()

    let sixteenth = PayPeriod.monthly(startDay: 16, payoutMonthOffset: 0)
    let updated = try await store.changeJobPayPeriod(
      id: created.id, to: sixteenth, afterWindowEnding: "2026-10-31")

    let localRecord = try await store.jobCopy(id: created.id)
    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, [.payPeriod, .payPeriodHistory])
    XCTAssertEqual(updated.pay_period, sixteenth)
    XCTAssertEqual(
      updated.pay_period_history,
      [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)])
    let schedule = PayoutSchedule(job: updated, fallbackPayrollDay: 1)
    XCTAssertEqual(schedule.payoutDate(for: "2026-10-10"), "2026-11-20")
    XCTAssertEqual(schedule.payoutDate(for: "2026-11-05"), "2026-11-20")

    let everyPeriod = try await store.changeJobPayPeriod(
      id: created.id, to: sixteenth, afterWindowEnding: nil)
    XCTAssertEqual(everyPeriod.pay_period_history, [])
    XCTAssertEqual(
      PayoutSchedule(job: everyPeriod, fallbackPayrollDay: 1).payoutDate(for: "2026-10-10"),
      "2026-10-20")
  }

  /// The editor saves the payday, then the pay period. The new payday must start with the first
  /// pay period under the new period, as the editor's list of pay periods showed it.
  internal func testAPaydayAndPayPeriodSavedTogetherMatchTheEditorsPreview() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
      payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
    var draft = PayoutChangeDraft(
      schedule: PayoutSchedule(job: created, fallbackPayrollDay: 20), today: "2026-11-18",
      items: [.payday, .payPeriod])
    let november = try XCTUnwrap(draft.upcomingWindows.first { $0.start == "2026-11-01" })
    draft.choose(november)
    draft.payday.newDay = 25
    draft.period = .monthly(startDay: 16, payoutMonthOffset: 0)
    let shown = draft.firstWindow(startingWith: november)
    XCTAssertEqual(
      shown, PayWindow(start: "2026-11-01", end: "2026-11-15", payoutDate: "2026-11-25"))

    let payday = try XCTUnwrap(draft.paydayResult)
    let period = try XCTUnwrap(draft.periodResult)
    _ = try await store.updateJobPayday(id: created.id, timeline: payday)
    let saved = try await store.changeJobPayPeriod(
      id: created.id, to: period.period, afterWindowEnding: period.afterWindowEnding)

    let schedule = PayoutSchedule(job: saved, fallbackPayrollDay: 20)
    XCTAssertEqual(schedule.window(containing: "2026-11-01"), shown)
    XCTAssertEqual(schedule.payoutDate(for: "2026-10-31"), "2026-11-20")
    XCTAssertEqual(schedule, draft.resultSchedule)
  }

  internal func testChangeJobPayPeriodRefusesMoreChangesThanTheServerKeeps() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
      payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
    let periods = [PayPeriod.calendarMonth, .monthly(startDay: 16, payoutMonthOffset: 0)]
    var month = (year: 2_020, month: 1)
    for index in 0..<PayPeriodChange.historyLimit {
      _ = try await store.changeJobPayPeriod(
        id: created.id, to: periods[(index + 1) % 2],
        afterWindowEnding: String(format: "%04d-%02d-10", month.year, month.month))
      month = PayPeriodCalendar.nextYearMonth(from: PayPeriodCalendar.nextYearMonth(from: month))
    }
    let full = try await store.jobCopy(id: created.id)
    XCTAssertEqual(full?.toJob().pay_period_history.count, PayPeriodChange.historyLimit)

    do {
      _ = try await store.changeJobPayPeriod(
        id: created.id, to: periods[1], afterWindowEnding: "2030-01-10")
      XCTFail("A 51st change must be refused")
    } catch LocalStoreWriteError.historyLimit {
      let unchanged = try await store.jobCopy(id: created.id)
      XCTAssertEqual(unchanged?.toJob().pay_period_history, full?.toJob().pay_period_history)
    }
  }

  internal func testAPayPeriodSavedWithOtherPaySettingsKeepsTheHistoryConsistent() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId, name: "Store", color: nil, currency: "kr", isDefault: false, sortOrder: 0,
      payrollDay: 20, halfTaxMonth: nil, monthlyGoal: nil)
    let sixteenth = PayPeriod.monthly(startDay: 16, payoutMonthOffset: 0)
    _ = try await store.changeJobPayPeriod(
      id: created.id, to: sixteenth, afterWindowEnding: "2026-10-31")
    await store.markJobClean(id: created.id)
    try await store.save()

    let restated = try await store.updateJobPaySettings(
      id: created.id, payrollDay: nil, halfTaxMonth: 12, monthlyGoal: nil, payPeriod: sixteenth)
    XCTAssertEqual(
      restated.pay_period_history,
      [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)])
    let restatedRecord = try await store.jobCopy(id: created.id)
    XCTAssertEqual(restatedRecord?.dirtyFieldKeys, [.halfTaxMonth])

    let back = try await store.updateJobPaySettings(
      id: created.id, payrollDay: nil, halfTaxMonth: 12, monthlyGoal: nil, payPeriod: nil)
    XCTAssertNil(back.pay_period)
    XCTAssertEqual(back.pay_period_history, [])
    let backRecord = try await store.jobCopy(id: created.id)
    XCTAssertEqual(backRecord?.dirtyFieldKeys, [.halfTaxMonth, .payPeriod, .payPeriodHistory])
  }

  internal func testReorderJobsDirtiesOnlyJobsWhoseOrderChanged() async throws {
    let store = try makeStoreActor()
    var jobIds: [String] = []
    for (index, name) in ["Cafe", "Shop", "Bar"].enumerated() {
      let created = try await store.createJob(
        userId: userId,
        name: name,
        color: nil,
        currency: "kr",
        isDefault: index == 0,
        sortOrder: index,
        payrollDay: 25,
        halfTaxMonth: nil,
        monthlyGoal: nil
      )
      await store.markJobClean(id: created.id)
      jobIds.append(created.id)
    }
    try await store.save()

    // Swap the last two: Cafe, Bar, Shop. Cafe keeps its place.
    try await store.reorderJobs(userId: userId, orderedJobIds: [jobIds[0], jobIds[2], jobIds[1]])

    let cafeRecord = try await store.jobCopy(id: jobIds[0])
    let shopRecord = try await store.jobCopy(id: jobIds[1])
    let barRecord = try await store.jobCopy(id: jobIds[2])
    let cafe = try XCTUnwrap(cafeRecord)
    let shop = try XCTUnwrap(shopRecord)
    let bar = try XCTUnwrap(barRecord)
    XCTAssertEqual([cafe.sortOrder, bar.sortOrder, shop.sortOrder], [0, 1, 2])
    XCTAssertEqual(bar.syncStatus, .dirty)
    XCTAssertEqual(bar.dirtyFieldKeys, Set([.sortOrder]))
    XCTAssertEqual(shop.dirtyFieldKeys, Set([.sortOrder]))
    XCTAssertEqual(cafe.syncStatus, .clean)
    XCTAssertEqual(cafe.dirtyFieldKeys, [])
  }

  internal func testUpdateJobMetadataTracksChangedFieldsAfterClean() async throws {
    let store = try makeStoreActor()

    let created = try await store.createJob(
      userId: userId,
      name: "Store",
      color: nil,
      currency: "kr",
      isDefault: false,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: nil,
      monthlyGoal: nil
    )

    await store.markJobClean(id: created.id)
    try await store.save()

    _ = try await store.updateJobMetadata(
      id: created.id,
      name: "Store Updated",
      color: nil
    )

    let localRecord = try await store.jobCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.name, "Store Updated")
    XCTAssertEqual(local.dirtyFieldKeys, Set([.name]))
  }

  internal func testDeletingActiveOrRestoredJobRequiresArchivingWithoutMutatingJob() async throws {
    let store = try makeStoreActor()
    let created = try await store.createJob(
      userId: userId,
      name: "Store",
      color: nil,
      currency: "kr",
      isDefault: false,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: nil,
      monthlyGoal: nil
    )

    for restored in [false, true] {
      if restored {
        _ = try await store.archiveJob(id: created.id)
        _ = try await store.restoreJob(id: created.id, sortOrder: 0)
      }
      await store.markJobClean(id: created.id)
      try await store.save()

      do {
        try await store.validateArchivedJobDeletion(userId: userId, jobId: created.id)
        XCTFail("Deleting an active job must require archiving first")
      } catch JobsRepositoryError.cannotDeleteUnarchivedJob {
        // Expected for both new and restored active jobs.
      }

      let localRecord = try await store.jobCopy(id: created.id)
      let local = try XCTUnwrap(localRecord)
      XCTAssertNil(local.archivedAt)
      XCTAssertNil(local.deletedAt)
      XCTAssertEqual(local.syncStatus, .clean)
      XCTAssertTrue(local.dirtyFieldKeys.isEmpty)
    }
  }

  private func makeArchivedJobWithHistory(store: LocalStoreActor, ownerId: String) async throws
    -> String
  {
    let job = try await store.createJob(
      userId: ownerId, name: "Store", color: nil, currency: "kr", isDefault: false,
      sortOrder: 0, payrollDay: 25, halfTaxMonth: nil, monthlyGoal: nil
    )
    _ = try await store.createUserShift(
      id: job.id, userId: ownerId, jobId: job.id,
      shiftDate: makeDate("2026-01-12"), startTime: "09:00", endTime: "17:00",
      customSupplements: nil
    )
    let recurring = try await store.createRecurringShift(
      userId: ownerId, jobId: job.id, startTime: "09:00", endTime: "17:00",
      repeatIntervalWeeks: 1, selectedDays: ["1": "2026-01-12"], endCondition: nil,
      exclusions: nil, dateSpecificSupplements: nil
    )
    let adjustment = try await store.createPayrollAdjustment(
      userId: ownerId, jobId: job.id, amount: 100, currency: "kr", category: .bonus,
      taxTreatment: .grossTaxable, description: "Bonus", note: nil, earnedFromDate: nil,
      earnedToDate: nil, payoutDate: makeDate("2026-01-31")
    )
    let snapshot = try await store.createWageSnapshot(
      userId: ownerId, jobId: job.id, fromDate: nil, hourlyWage: 200, wageLevel: nil,
      tariffTypeId: nil, supplements: SupplementRulesSnapshot(rules: []), taxEnabled: nil,
      taxPercentage: nil, breakEnabled: nil, breakMethod: nil, breakThresholdHours: nil,
      breakDeductionMinutes: nil
    )
    _ = try await store.archiveJob(id: job.id)
    await store.markJobClean(id: job.id)
    await store.markShiftClean(id: job.id)
    await store.markRecurringShiftClean(id: recurring.id)
    await store.markPayrollAdjustmentClean(id: adjustment.id)
    await store.markWageSnapshotClean(id: snapshot.id)
    try await store.save()
    return job.id
  }

  private func deletionReceipt(jobId: String, ownerId: String, deletedAt: Date?)
    -> JobDeletionPreview
  {
    JobDeletionPreview(
      jobId: jobId, userId: ownerId, jobName: "Store", jobRevision: 5,
      confirmationToken: "reviewed",
      userShifts: 1, recurringShifts: 1, payrollAdjustments: 1, wageSnapshots: 1,
      deletedAtEpoch: deletedAt?.timeIntervalSince1970
    )
  }

  internal func testConfirmedJobDeletionRemovesCachedHistoryAndPreservesOtherJobsAndUsers()
    async throws
  {
    let store = try makeStoreActor()
    let jobId = try await makeArchivedJobWithHistory(store: store, ownerId: userId)
    let otherJobId = try await makeArchivedJobWithHistory(store: store, ownerId: userId)
    let otherUserJobId = try await makeArchivedJobWithHistory(store: store, ownerId: "other-user")
    try await store.validateArchivedJobDeletion(userId: userId, jobId: jobId)
    let deletedAt = makeDate("2026-09-08")
    try await store.applyConfirmedJobDeletion(
      userId: userId, receipt: deletionReceipt(jobId: jobId, ownerId: userId, deletedAt: deletedAt)
    )

    let jobs = try await store.allJobCopies(userId: userId)
    XCTAssertEqual(jobs.first { $0.id == jobId }?.deletedAt, deletedAt)
    XCTAssertEqual(jobs.first { $0.id == jobId }?.serverRevision, 5)
    XCTAssertEqual(jobs.first { $0.id == jobId }?.syncStatus, .clean)
    XCTAssertNil(jobs.first { $0.id == otherJobId }?.deletedAt)
    let shifts = try await store.allUserShiftCopies(userId: userId)
    XCTAssertEqual(shifts.first { $0.jobId == jobId }?.serverDeletedAt, deletedAt)
    XCTAssertEqual(shifts.first { $0.jobId == jobId }?.syncStatus, .clean)
    XCTAssertNil(shifts.first { $0.jobId == otherJobId }?.serverDeletedAt)
    let recurring = try await store.allRecurringShiftCopies(userId: userId)
    XCTAssertEqual(recurring.first { $0.jobId == jobId }?.serverDeletedAt, deletedAt)
    XCTAssertNil(recurring.first { $0.jobId == otherJobId }?.serverDeletedAt)
    let adjustments = try await store.allPayrollAdjustmentCopies(userId: userId)
    XCTAssertEqual(adjustments.first { $0.jobId == jobId }?.serverDeletedAt, deletedAt)
    XCTAssertNil(adjustments.first { $0.jobId == otherJobId }?.serverDeletedAt)
    let snapshots = try await store.allWageSnapshotCopies(userId: userId)
    XCTAssertEqual(snapshots.first { $0.jobId == jobId }?.serverDeletedAt, deletedAt)
    XCTAssertNil(snapshots.first { $0.jobId == otherJobId }?.serverDeletedAt)
    try await store.validateArchivedJobDeletion(userId: "other-user", jobId: otherUserJobId)
  }

  internal func testJobDeletionRequiresSyncedHistoryAndConfirmedServerReceipt() async throws {
    let store = try makeStoreActor()
    let jobId = try await makeArchivedJobWithHistory(store: store, ownerId: userId)
    _ = try await store.markShiftPendingDelete(id: jobId)
    do {
      try await store.validateArchivedJobDeletion(userId: userId, jobId: jobId)
      XCTFail("Pending history must be synced before confirming deletion")
    } catch JobsRepositoryError.deletionSyncRequired {}

    do {
      try await store.applyConfirmedJobDeletion(
        userId: userId, receipt: deletionReceipt(jobId: jobId, ownerId: userId, deletedAt: nil)
      )
      XCTFail("A preview must not delete local history")
    } catch JobsRepositoryError.deletionRefreshFailed {}
    let job = try await store.jobCopy(id: jobId)
    XCTAssertNil(job?.deletedAt)
  }

  internal func testConfirmedJobDeletionRejectsAnotherOwner() async throws {
    let store = try makeStoreActor()
    let jobId = try await makeArchivedJobWithHistory(store: store, ownerId: userId)
    do {
      try await store.applyConfirmedJobDeletion(
        userId: "other-user",
        receipt: deletionReceipt(jobId: jobId, ownerId: "other-user", deletedAt: Date())
      )
      XCTFail("A receipt cannot delete another account's cached job")
    } catch JobsRepositoryError.jobNotFound {}
    try await store.validateArchivedJobDeletion(userId: userId, jobId: jobId)
  }

  internal func testResolveStoredJobConflictKeepServerOverwritesLocal() async throws {
    let store = try makeStoreActor()

    let created = try await store.createJob(
      userId: userId,
      name: "Local Job",
      color: "#111111",
      currency: "kr",
      isDefault: false,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: nil,
      monthlyGoal: 25_000
    )

    let serverUpdatedAt = makeDate("2026-03-06", "12:00")
    let serverSnapshot = JobServerSnapshot(
      name: "Server Job",
      color: "#222222",
      currency: "kr",
      isDefault: true,
      sortOrder: 2,
      payrollDay: 20,
      halfTaxMonth: 11,
      payPeriod: .calendarMonth,
      payPeriodHistory: [],
      paydayHistory: [],
      monthlyGoal: 35_000,
      archivedAt: nil,
      deletedAt: nil,
      updatedAt: serverUpdatedAt,
      revision: 5
    )

    await store.markJobConflict(id: created.id, serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredJobConflictKeepServer(id: created.id)

    let localRecord = try await store.jobCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .clean)
    XCTAssertEqual(local.name, "Server Job")
    XCTAssertEqual(local.color, "#222222")
    XCTAssertEqual(local.isDefault, true)
    XCTAssertEqual(local.sortOrder, 2)
    XCTAssertEqual(local.payrollDay, 20)
    XCTAssertEqual(local.halfTaxMonth, 11)
    XCTAssertEqual(local.monthlyGoal, 35_000)
    XCTAssertEqual(local.serverRevision, 5)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
    XCTAssertEqual(local.dirtyFieldKeys.isEmpty, true)

    let syncedSnapshot = try XCTUnwrap(JobServerSnapshot.decode(from: local.lastSyncedSnapshot))
    XCTAssertEqual(syncedSnapshot, serverSnapshot)
  }

  internal func testResolveStoredJobConflictKeepLocalKeepsLocalValuesAndUpdatesServerMetadata()
    async throws
  {
    let store = try makeStoreActor()

    let created = try await store.createJob(
      userId: userId,
      name: "Local Job",
      color: "#111111",
      currency: "kr",
      isDefault: false,
      sortOrder: 0,
      payrollDay: 25,
      halfTaxMonth: nil,
      monthlyGoal: nil
    )

    await store.markJobClean(id: created.id)
    try await store.save()

    _ = try await store.updateJobMetadata(
      id: created.id,
      name: "Local Edited Job",
      color: "#111111"
    )

    let serverUpdatedAt = makeDate("2026-03-06", "17:00")
    let serverSnapshot = JobServerSnapshot(
      name: "Server Job",
      color: "#222222",
      currency: "kr",
      isDefault: true,
      sortOrder: 4,
      payrollDay: 20,
      halfTaxMonth: 11,
      payPeriod: .calendarMonth,
      payPeriodHistory: [],
      paydayHistory: [],
      monthlyGoal: 40_000,
      archivedAt: nil,
      deletedAt: nil,
      updatedAt: serverUpdatedAt,
      revision: 8
    )

    await store.markJobConflict(id: created.id, serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredJobConflictKeepLocal(id: created.id)

    let localRecord = try await store.jobCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.name, "Local Edited Job")
    XCTAssertEqual(local.serverRevision, 8)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
  }

  internal func testCreateWageSnapshotMarksAllFieldsDirty() async throws {
    let store = try makeStoreActor()

    let created = try await store.createWageSnapshot(
      userId: userId,
      jobId: "job-1",
      fromDate: makeDate("2026-03-01"),
      hourlyWage: 215,
      wageLevel: nil,
      tariffTypeId: nil,
      supplements: SupplementRulesSnapshot(rules: []),
      taxEnabled: true,
      taxPercentage: 20,
      breakEnabled: true,
      breakMethod: "proportional",
      breakThresholdHours: 5.5,
      breakDeductionMinutes: 30
    )

    let localRecord = try await store.wageSnapshotCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.dirtyFieldKeys, Set(WageSnapshotField.allCases))
  }

  internal func testUpdateWageSnapshotTracksChangedFieldsAfterClean() async throws {
    let store = try makeStoreActor()

    let created = try await store.createWageSnapshot(
      userId: userId,
      jobId: nil,
      fromDate: nil,
      hourlyWage: 200,
      wageLevel: nil,
      tariffTypeId: nil,
      supplements: SupplementRulesSnapshot(rules: []),
      taxEnabled: nil,
      taxPercentage: nil,
      breakEnabled: nil,
      breakMethod: nil,
      breakThresholdHours: nil,
      breakDeductionMinutes: nil
    )

    await store.markWageSnapshotClean(id: created.id)
    try await store.save()

    _ = try await store.updateWageSnapshot(
      id: created.id,
      jobId: nil,
      hourlyWage: 230,
      wageLevel: nil,
      tariffTypeId: nil,
      supplements: nil,
      taxEnabled: nil,
      taxPercentage: nil,
      breakEnabled: nil,
      breakMethod: nil,
      breakThresholdHours: nil,
      breakDeductionMinutes: nil
    )

    let localRecord = try await store.wageSnapshotCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.hourlyWage, 230)
    XCTAssertEqual(local.dirtyFieldKeys, Set([.hourlyWage]))
  }

  internal func testMovingPayHistoryDatePersistsAndMarksDateForSync() async throws {
    let store = try makeStoreActor()
    let created = try await createPayHistorySnapshot(in: store, fromDate: "2026-01-01")
    await store.markWageSnapshotClean(id: created.id)
    let updated = try await movePayHistorySnapshot(created.id, in: store, to: "2026-02-01")
    let record = try await store.wageSnapshotCopy(id: created.id)
    let local = try XCTUnwrap(record)

    XCTAssertEqual(updated.from_date, "2026-02-01")
    XCTAssertEqual(local.fromDateString, "2026-02-01")
    XCTAssertEqual(local.dirtyFieldKeys, Set([.fromDate]))
    XCTAssertEqual(local.syncStatus, .dirty)
  }

  internal func testMovingPayHistoryRejectsConflictingDateBeforeChangingAnyValues() async throws {
    let store = try makeStoreActor()
    let created = try await createPayHistorySnapshot(in: store, fromDate: "2026-01-01")
    _ = try await createPayHistorySnapshot(in: store, fromDate: "2026-02-01")
    await store.markWageSnapshotClean(id: created.id)
    do {
      _ = try await movePayHistorySnapshot(created.id, in: store, to: "2026-02-01", wage: 999)
      XCTFail("A second period on the same date must be rejected")
    } catch {
      XCTAssertEqual(error as? WageSnapshotDateError, .dateConflict)
    }
    let record = try await store.wageSnapshotCopy(id: created.id)
    let local = try XCTUnwrap(record)
    XCTAssertEqual(local.fromDateString, "2026-01-01")
    XCTAssertEqual(local.hourlyWage, 200)
    XCTAssertEqual(local.syncStatus, .clean)
  }

  internal func testBaselineCannotBeTurnedIntoADatedEntry() async throws {
    let store = try makeStoreActor()
    let created = try await createPayHistorySnapshot(in: store, fromDate: nil)
    do {
      _ = try await movePayHistorySnapshot(created.id, in: store, to: "2026-02-01")
      XCTFail("The baseline must continue covering earlier work")
    } catch {
      XCTAssertEqual(error as? WageSnapshotDateError, .baselineMustRemainUndated)
    }
    let record = try await store.wageSnapshotCopy(id: created.id)
    XCTAssertNil(record?.fromDate)
  }

  private func createPayHistorySnapshot(in store: LocalStoreActor, fromDate: String?) async throws
    -> WageSnapshot
  {
    try await store.createWageSnapshot(
      userId: userId, jobId: "job-1", fromDate: fromDate.flatMap { Date.fromISODateString($0) },
      hourlyWage: 200, wageLevel: nil, tariffTypeId: nil,
      supplements: SupplementRulesSnapshot(rules: []), taxEnabled: nil, taxPercentage: nil,
      breakEnabled: nil, breakMethod: nil, breakThresholdHours: nil, breakDeductionMinutes: nil
    )
  }

  private func movePayHistorySnapshot(
    _ id: String, in store: LocalStoreActor, to date: String, wage: Double? = nil
  ) async throws -> WageSnapshot {
    try await store.updateWageSnapshot(
      id: id, fromDate: makeDate(date), hourlyWage: wage, wageLevel: nil, tariffTypeId: nil,
      supplements: nil, taxEnabled: nil, taxPercentage: nil, breakEnabled: nil, breakMethod: nil,
      breakThresholdHours: nil, breakDeductionMinutes: nil
    )
  }

  internal func testMarkWageSnapshotPendingDeleteSetsPendingDeleteStatus() async throws {
    let store = try makeStoreActor()

    let created = try await store.createWageSnapshot(
      userId: userId,
      jobId: nil,
      fromDate: nil,
      hourlyWage: 200,
      wageLevel: nil,
      tariffTypeId: nil,
      supplements: SupplementRulesSnapshot(rules: []),
      taxEnabled: nil,
      taxPercentage: nil,
      breakEnabled: nil,
      breakMethod: nil,
      breakThresholdHours: nil,
      breakDeductionMinutes: nil
    )

    try await store.markWageSnapshotPendingDelete(id: created.id)

    let localRecord = try await store.wageSnapshotCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .pendingDelete)
  }

  internal func testResolveStoredWageSnapshotConflictKeepServerOverwritesLocal() async throws {
    let store = try makeStoreActor()

    let created = try await store.createWageSnapshot(
      userId: userId,
      jobId: "job-local",
      fromDate: makeDate("2026-03-01"),
      hourlyWage: 200,
      wageLevel: nil,
      tariffTypeId: nil,
      supplements: SupplementRulesSnapshot(rules: []),
      taxEnabled: true,
      taxPercentage: 20,
      breakEnabled: true,
      breakMethod: "proportional",
      breakThresholdHours: 5.5,
      breakDeductionMinutes: 30
    )

    let serverUpdatedAt = makeDate("2026-03-09", "10:00")
    let serverSnapshot = WageSnapshotServerSnapshot(
      jobId: "job-server",
      fromDate: "2026-03-15",
      hourlyWage: 260,
      wageLevel: 4,
      tariffTypeId: "hk_retail",
      supplements: try kCanonicalJSONEncoder.encode(
        SupplementRulesSnapshot(
          rules: [SupplementRule(days: [1], from: "18:00", to: "24:00", rate: 22)]
        )
      ),
      overtime: try kCanonicalJSONEncoder.encode(OvertimeConfig.seededDefaults),
      taxEnabled: false,
      taxPercentage: 0,
      breakEnabled: false,
      breakMethod: "none",
      breakThresholdHours: 6.0,
      breakDeductionMinutes: 0,
      updatedAt: serverUpdatedAt,
      revision: 11,
      deletedAt: nil
    )

    await store.markWageSnapshotConflict(id: created.id, serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredWageSnapshotConflictKeepServer(id: created.id)

    let localRecord = try await store.wageSnapshotCopy(id: created.id)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .clean)
    XCTAssertEqual(local.jobId, "job-server")
    XCTAssertEqual(local.fromDateString, "2026-03-15")
    XCTAssertEqual(local.hourlyWage, 260)
    XCTAssertEqual(local.wageLevel, 4)
    XCTAssertEqual(local.tariffTypeId, "hk_retail")
    XCTAssertEqual(local.toWageSnapshot().overtime, .seededDefaults)
    XCTAssertEqual(local.taxEnabled, false)
    XCTAssertEqual(local.taxPercentage, 0)
    XCTAssertEqual(local.breakEnabled, false)
    XCTAssertEqual(local.breakMethod, "none")
    XCTAssertEqual(local.breakThresholdHours, 6.0)
    XCTAssertEqual(local.breakDeductionMinutes, 0)
    XCTAssertEqual(local.serverRevision, 11)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
    XCTAssertEqual(local.dirtyFieldKeys.isEmpty, true)

    let syncedSnapshot = try XCTUnwrap(
      WageSnapshotServerSnapshot.decode(from: local.lastSyncedSnapshot)
    )
    XCTAssertEqual(syncedSnapshot, serverSnapshot)
  }

  internal func testUpdateUserSettingsMarksThemeDirtyEvenWhenValueIsUnchanged() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserSettings(
      userId: userId,
      payrollDay: nil,
      currency: nil,
      theme: "dark"
    )

    await store.markUserSettingsClean(userId: userId)
    try await store.save()

    _ = try await store.updateUserSettings(
      userId: userId,
      monthlyGoal: nil,
      monthlyGoalsByMonth: nil,
      defaultShiftsView: nil,
      profilePictureUrl: nil,
      payrollDay: nil,
      theme: "dark",
      calendarContentColorStyle: nil,
      showDashboardClockButtons: nil,
      halfTaxMonth: nil,
      currency: nil,
      defaultStartupTab: nil
    )

    let localRecord = try await store.userSettingsCopy(userId: userId)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.theme, "dark")
    XCTAssertEqual(local.dirtyFieldKeys, Set([.theme]))
  }

  internal func testResolveStoredUserSettingsConflictKeepServerOverwritesLocal() async throws {
    let store = try makeStoreActor()

    _ = try await store.createUserSettings(
      userId: userId,
      payrollDay: 25,
      currency: "NOK",
      theme: "dark",
      calendarContentColorStyle: "monochrome",
      showDashboardClockButtons: false,
      monthlyGoal: 30_000,
      monthlyGoalsByMonth: ["2026-03": 32_000],
      defaultShiftsView: "list",
      halfTaxMonth: 12,
      defaultStartupTab: "stats"
    )

    let serverUpdatedAt = makeDate("2026-03-08", "11:00")
    let serverSnapshot = UserSettingsServerSnapshot(
      monthlyGoal: 42_000,
      monthlyGoalsByMonth: ["2026-03": 43_000],
      defaultShiftsView: "calendar",
      profilePictureUrl: "https://tidex.no/avatar.png",
      payrollDay: 20,
      theme: "light",
      calendarContentColorStyle: "workplace",
      showDashboardClockButtons: true,
      halfTaxMonth: nil,
      currency: "SEK",
      defaultStartupTab: "home",
      lastActive: serverUpdatedAt,
      updatedAt: serverUpdatedAt,
      revision: 12
    )

    await store.markUserSettingsConflict(userId: userId, serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredUserSettingsConflictKeepServer(userId: userId)

    let localRecord = try await store.userSettingsCopy(userId: userId)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .clean)
    XCTAssertEqual(local.monthlyGoal, 42_000)
    XCTAssertEqual(local.monthlyGoalsByMonth, ["2026-03": 43_000])
    XCTAssertEqual(local.defaultShiftsView, "calendar")
    XCTAssertEqual(local.profilePictureUrl, "https://tidex.no/avatar.png")
    XCTAssertEqual(local.payrollDay, 20)
    XCTAssertEqual(local.theme, "light")
    XCTAssertEqual(local.calendarContentColorStyle, "workplace")
    XCTAssertEqual(local.showDashboardClockButtons, true)
    XCTAssertNil(local.halfTaxMonth)
    XCTAssertEqual(local.currency, "SEK")
    XCTAssertEqual(local.defaultStartupTab, "home")
    XCTAssertEqual(local.lastActive, serverUpdatedAt)
    XCTAssertEqual(local.serverRevision, 12)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
    XCTAssertEqual(local.dirtyFieldKeys.isEmpty, true)

    let syncedSnapshot = try XCTUnwrap(
      UserSettingsServerSnapshot.decode(from: local.lastSyncedSnapshot)
    )
    XCTAssertEqual(syncedSnapshot, serverSnapshot)
  }

  internal func
    testResolveStoredUserSettingsConflictKeepLocalKeepsLocalValuesAndUpdatesServerMetadata()
    async throws
  {
    let store = try makeStoreActor()

    _ = try await store.createUserSettings(
      userId: userId,
      payrollDay: 25,
      currency: "NOK",
      theme: "dark"
    )

    await store.markUserSettingsClean(userId: userId)
    try await store.save()

    _ = try await store.updateUserSettings(
      userId: userId,
      monthlyGoal: nil,
      monthlyGoalsByMonth: nil,
      defaultShiftsView: nil,
      profilePictureUrl: nil,
      payrollDay: nil,
      theme: "dark",
      calendarContentColorStyle: nil,
      showDashboardClockButtons: nil,
      halfTaxMonth: nil,
      currency: "NOK",
      defaultStartupTab: nil
    )

    let serverUpdatedAt = makeDate("2026-03-08", "18:00")
    let serverSnapshot = UserSettingsServerSnapshot(
      monthlyGoal: 45_000,
      monthlyGoalsByMonth: [:],
      defaultShiftsView: "calendar",
      profilePictureUrl: nil,
      payrollDay: 20,
      theme: "light",
      calendarContentColorStyle: "workplace",
      showDashboardClockButtons: true,
      halfTaxMonth: nil,
      currency: "SEK",
      defaultStartupTab: "home",
      lastActive: serverUpdatedAt,
      updatedAt: serverUpdatedAt,
      revision: 14
    )

    await store.markUserSettingsConflict(userId: userId, serverSnapshot: serverSnapshot)
    try await store.save()

    try await store.resolveStoredUserSettingsConflictKeepLocal(userId: userId)

    let localRecord = try await store.userSettingsCopy(userId: userId)

    let local = try XCTUnwrap(localRecord)
    XCTAssertEqual(local.syncStatus, .dirty)
    XCTAssertEqual(local.theme, "dark")
    XCTAssertEqual(local.currency, "NOK")
    XCTAssertEqual(local.serverRevision, 14)
    XCTAssertEqual(local.serverUpdatedAt, serverUpdatedAt)
    XCTAssertNil(local.conflictServerSnapshot)
  }
  internal func testResetAllDataClearsExistingRowsAndLeavesTheContainerUsable() async throws {
    let store = try makeStoreActor()

    try await store.upsertJob(
      LocalJob(
        id: "job-1",
        userId: userId,
        name: "Before reset",
        isDefault: false,
        sortOrder: 0,
        serverUpdatedAt: Date(timeIntervalSince1970: 1),
        serverRevision: 1,
        lastSyncedSnapshot: Data(),
        localUpdatedAt: Date(timeIntervalSince1970: 1)
      ))
    try await store.save()
    let jobsBeforeReset = try await store.allJobCopies(userId: userId)
    XCTAssertEqual(jobsBeforeReset.count, 1)

    await store.resetAllData()
    let jobsAfterFirstReset = try await store.allJobCopies(userId: userId)
    XCTAssertEqual(jobsAfterFirstReset.count, 0)

    // The container must still accept writes after erase().
    try await store.upsertJob(
      LocalJob(
        id: "job-2",
        userId: userId,
        name: "After reset",
        isDefault: false,
        sortOrder: 0,
        serverUpdatedAt: Date(timeIntervalSince1970: 2),
        serverRevision: 1,
        lastSyncedSnapshot: Data(),
        localUpdatedAt: Date(timeIntervalSince1970: 2)
      ))
    try await store.save()

    let jobsAfterReset = try await store.allJobCopies(userId: userId)
    XCTAssertEqual(jobsAfterReset.count, 1)
    XCTAssertEqual(jobsAfterReset.first?.name, "After reset")
  }

  deinit {
    // Required explicitly by the repository.s lifecycle lint policy.
  }
}

// MARK: - Planned pay changes

extension LocalStoreDirtyTrackingTests {
  internal func testPlannedPayChangeLandsEveryWriteInOneSave() async throws {
    let store = try makeStoreActor()
    let baseline = try await createTaxedSnapshot(in: store, fromDate: nil, wage: 200)
    let raise = try await createTaxedSnapshot(in: store, fromDate: "2027-01-01", wage: 220)
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.taxPercentage = 25
    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [raise, baseline])
    XCTAssertEqual(writes.count, 2)

    try await store.applyWageSnapshotWrites(writes, userId: userId, jobId: "job-1")

    let saved = try await store.allWageSnapshotCopies(userId: userId).map { $0.toWageSnapshot() }
    XCTAssertEqual(saved.count, 3)
    func entry(on day: String) throws -> WageSnapshot {
      try XCTUnwrap(SnapshotsService.snapshotForDate(day, from: saved), day)
    }
    XCTAssertEqual(try entry(on: "2026-11-30").effectiveTaxPercentage, 20)
    XCTAssertEqual(try entry(on: "2026-12-15").effectiveTaxPercentage, 25)
    XCTAssertEqual(try entry(on: "2027-02-01").hourly_wage, 220)
    XCTAssertEqual(try entry(on: "2027-02-01").effectiveTaxPercentage, 25)
  }

  internal func testPlannedPayChangeSavesNothingWhenOneWriteFails() async throws {
    let store = try makeStoreActor()
    let baseline = try await createTaxedSnapshot(in: store, fromDate: nil, wage: 200)
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.fromDate = Date.fromISODateString("2026-12-01")
    settings.taxPercentage = 25

    do {
      try await store.applyWageSnapshotWrites(
        [.create(settings), .update(id: "deleted-elsewhere", settings)], userId: userId,
        jobId: "job-1")
      XCTFail("A write to a missing entry must fail the whole change")
    } catch {
      XCTAssertEqual(error as? LocalStoreWriteError, .notFound)
    }

    let saved = try await store.allWageSnapshotCopies(userId: userId)
    XCTAssertEqual(saved.map(\.id), [baseline.id])
  }

  private func createTaxedSnapshot(in store: LocalStoreActor, fromDate: String?, wage: Double)
    async throws -> WageSnapshot
  {
    try await store.createWageSnapshot(
      userId: userId, jobId: "job-1", fromDate: fromDate.flatMap { Date.fromISODateString($0) },
      hourlyWage: wage, wageLevel: nil, tariffTypeId: nil,
      supplements: SupplementRulesSnapshot(rules: []), taxEnabled: true, taxPercentage: 20,
      breakEnabled: nil, breakMethod: nil, breakThresholdHours: nil, breakDeductionMinutes: nil)
  }
}

// MARK: - Turning one occurrence of a repeating shift into a single shift

extension LocalStoreDirtyTrackingTests {

  private func makeRepeatingShiftWithNote(in store: LocalStoreActor) async throws -> String {
    let created = try await store.createRecurringShift(
      userId: userId, jobId: "job-1", startTime: "09:00", endTime: "17:00",
      repeatIntervalWeeks: 1, selectedDays: ["1": "2026-03-02"], endCondition: nil,
      exclusions: nil, dateSpecificSupplements: nil,
      dateSpecificNotes: ["2026-03-09": "Bring keys"])
    return created.id
  }

  /// The steps the schedule and the dashboard pass in, against the store.
  private func convertOccurrence(
    of id: String, in store: LocalStoreActor, createShift: () async throws -> Void
  ) async throws {
    try await RecurringOccurrenceConversion.run(
      createShift: createShift,
      removeOccurrence: {
        _ = try await store.addRecurringShiftExclusion(id: id, date: "2026-03-09")
      },
      clearNote: {
        _ = try await store.updateRecurringShiftDateSpecificNotes(id: id, dateSpecificNotes: [:])
      })
  }

  internal func testAnOccurrenceWhoseShiftCannotBeCreatedKeepsItsDateAndNote() async throws {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShiftWithNote(in: store)

    do {
      // The job was archived, so the single shift cannot be saved.
      try await convertOccurrence(of: id, in: store) { throw JobPaySetupError.jobNotAvailable }
      XCTFail("The failed save must reach the caller")
    } catch {
      XCTAssertEqual(error as? JobPaySetupError, .jobNotAvailable)
    }

    let stored = try await store.recurringShiftCopy(id: id)
    let shift = try XCTUnwrap(stored)
    XCTAssertEqual(shift.decodedExclusions, [], "The occurrence is gone and nothing replaced it")
    XCTAssertEqual(shift.decodedDateSpecificNotes, ["2026-03-09": "Bring keys"])
  }

  internal func testAConvertedOccurrenceLeavesTheRepeatingShiftWithItsNoteOnTheNewShift()
    async throws
  {
    let store = try makeStoreActor()
    let id = try await makeRepeatingShiftWithNote(in: store)

    try await convertOccurrence(of: id, in: store) {
      _ = try await store.createUserShift(
        id: "single-1", userId: self.userId, jobId: "job-1",
        shiftDate: Date.fromDateAndTime("2026-03-09", time: "00:00") ?? Date(),
        startTime: "10:00", endTime: "17:00", note: "Bring keys", customSupplements: nil)
    }

    let stored = try await store.recurringShiftCopy(id: id)
    let shift = try XCTUnwrap(stored)
    XCTAssertEqual(shift.decodedExclusions, ["2026-03-09"])
    XCTAssertEqual(shift.decodedDateSpecificNotes, [:])
    let single = try await store.userShiftCopy(id: "single-1")
    XCTAssertEqual(try XCTUnwrap(single).note, "Bring keys")
  }
}
