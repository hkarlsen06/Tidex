import CoreData
import SwiftData
import XCTest

@testable import Tidex

@MainActor
internal final class LocalStoreMigrationTests: XCTestCase {
  private let userId = "migration-user"
  private let savedSnapshot = Data(
    """
    {"shiftDate":"2026-03-02","startTime":"08:00","endTime":"17:00",
    "updatedAt":"2026-03-01T12:00:00Z","revision":41}
    """.utf8)

  internal func testUnversionedStorePreservesOfflineWorkAndRemainsPersistent() throws {
    let storeURL = try temporaryStoreURL()
    try writeUnversionedStore(at: storeURL)

    try autoreleasepool {
      let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
      XCTAssertFalse(store.isStorageUnavailable)
      XCTAssertEqual(store.container.configurations.first?.url, storeURL)
      XCTAssertEqual(store.container.configurations.first?.isStoredInMemoryOnly, false)
      let context = store.mainContext
      let shifts = try context.fetch(FetchDescriptor<LocalUserShift>())
      XCTAssertEqual(shifts.count, 2)
      let dirtyShift = try XCTUnwrap(shifts.first { $0.id == "dirty-shift" })
      XCTAssertEqual(dirtyShift.syncStatus, .dirty)
      XCTAssertEqual(dirtyShift.dirtyFieldKeys, [.startTime, .note])
      XCTAssertEqual(dirtyShift.note, "Offline note")
      XCTAssertEqual(dirtyShift.lastSyncedSnapshot, savedSnapshot)
      let pendingDelete = try XCTUnwrap(shifts.first { $0.id == "deleted-shift" })
      XCTAssertEqual(pendingDelete.syncStatus, .pendingDelete)
      XCTAssertEqual(pendingDelete.serverRevision, 41)

      let message = try XCTUnwrap(context.fetch(FetchDescriptor<LocalMessage>()).first)
      XCTAssertEqual(message.body, "Queued offline")
      XCTAssertEqual(message.clientId, "offline-client-id")
      XCTAssertEqual(message.sendStateRaw, FriendMessageSendState.sending.rawValue)
      let draft = try XCTUnwrap(
        context.fetch(FetchDescriptor<LocalPendingFriendComposerDraft>()).first)
      XCTAssertEqual(draft.draftText, "Unsent draft")
      XCTAssertEqual(draft.attachmentData, Data([1, 2, 3]))
      let state = try XCTUnwrap(context.fetch(FetchDescriptor<LocalSyncState>()).first)
      XCTAssertEqual(state.lastRevisionUserShifts, 91)
      XCTAssertEqual(state.lastRevisionJobs, 92)

      dirtyShift.note = "Saved after upgrading"
      try context.save()
    }

    XCTAssertEqual(try modelHashes(at: storeURL), try freshStoreHashes(for: SchemaV3.self))
    let reopened = LocalStore(configuration: ModelConfiguration(url: storeURL))
    XCTAssertFalse(reopened.isStorageUnavailable)
    let shifts = try reopened.mainContext.fetch(FetchDescriptor<LocalUserShift>())
    XCTAssertEqual(shifts.first { $0.id == "dirty-shift" }?.note, "Saved after upgrading")
    XCTAssertEqual(shifts.first { $0.id == "deleted-shift" }?.syncStatus, .pendingDelete)
  }

  internal func testVersionOneStoreKeepsOfflineJobsAfterAddingPaydayHistory() throws {
    let storeURL = try temporaryStoreURL()
    let jobSnapshot = Data(#"{"name":"Cafe","revision":7}"#.utf8)
    try writeVersionOneStore(at: storeURL, jobSnapshot: jobSnapshot)

    try autoreleasepool {
      let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
      XCTAssertFalse(store.isStorageUnavailable)
      let context = store.mainContext
      let jobs = try context.fetch(FetchDescriptor<LocalJob>())
      let dirtyJob = try XCTUnwrap(jobs.first { $0.id == "dirty-job" })
      XCTAssertEqual(dirtyJob.syncStatus, .dirty)
      XCTAssertEqual(dirtyJob.dirtyFieldKeys, [.payrollDay, .name])
      XCTAssertEqual(dirtyJob.payrollDay, 20)
      XCTAssertEqual(dirtyJob.serverRevision, 7)
      XCTAssertEqual(dirtyJob.lastSyncedSnapshot, jobSnapshot)
      XCTAssertNil(dirtyJob.paydayHistoryJSON)
      XCTAssertEqual(dirtyJob.toJob().payday_history, [])
      let deletedJob = try XCTUnwrap(jobs.first { $0.id == "deleted-job" })
      XCTAssertEqual(deletedJob.syncStatus, .pendingDelete)
      XCTAssertNil(deletedJob.paydayHistoryJSON)
      let shift = try XCTUnwrap(context.fetch(FetchDescriptor<LocalUserShift>()).first)
      XCTAssertEqual(shift.dirtyFieldKeys, [.note])

      dirtyJob.paydayHistoryJSON =
        [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)].paydayHistoryStorageJSON
      try context.save()
    }

    let reopened = LocalStore(configuration: ModelConfiguration(url: storeURL))
    let saved = try reopened.mainContext.fetch(FetchDescriptor<LocalJob>()).first {
      $0.id == "dirty-job"
    }
    XCTAssertEqual(
      saved?.toJob().payday_history, [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)])
  }

  internal func testVersionTwoStoreKeepsOfflineJobsAfterAddingPayPeriodHistory() throws {
    let storeURL = try temporaryStoreURL()
    let jobSnapshot = Data(#"{"name":"Cafe","revision":8}"#.utf8)
    let paydayHistory = [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)]
    try writeVersionTwoStore(
      at: storeURL, jobSnapshot: jobSnapshot,
      paydayHistoryJSON: paydayHistory.paydayHistoryStorageJSON)

    try autoreleasepool {
      let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
      XCTAssertFalse(store.isStorageUnavailable)
      let context = store.mainContext
      let jobs = try context.fetch(FetchDescriptor<LocalJob>())
      let dirtyJob = try XCTUnwrap(jobs.first { $0.id == "dirty-job" })
      XCTAssertEqual(dirtyJob.syncStatus, .dirty)
      XCTAssertEqual(dirtyJob.dirtyFieldKeys, [.payrollDay, .paydayHistory])
      XCTAssertEqual(dirtyJob.serverRevision, 8)
      XCTAssertEqual(dirtyJob.lastSyncedSnapshot, jobSnapshot)
      XCTAssertEqual(dirtyJob.toJob().payday_history, paydayHistory)
      XCTAssertNil(dirtyJob.payPeriodHistoryJSON)
      XCTAssertEqual(dirtyJob.toJob().pay_period_history, [])
      let deletedJob = try XCTUnwrap(jobs.first { $0.id == "deleted-job" })
      XCTAssertEqual(deletedJob.syncStatus, .pendingDelete)
      let shift = try XCTUnwrap(context.fetch(FetchDescriptor<LocalUserShift>()).first)
      XCTAssertEqual(shift.dirtyFieldKeys, [.note])
      let message = try XCTUnwrap(context.fetch(FetchDescriptor<LocalMessage>()).first)
      XCTAssertEqual(message.sendStateRaw, FriendMessageSendState.sending.rawValue)

      dirtyJob.payPeriodHistoryJSON =
        [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)]
        .payPeriodHistoryStorageJSON
      try context.save()
    }

    XCTAssertEqual(try modelHashes(at: storeURL), try freshStoreHashes(for: SchemaV3.self))
    let reopened = LocalStore(configuration: ModelConfiguration(url: storeURL))
    let saved = try reopened.mainContext.fetch(FetchDescriptor<LocalJob>()).first {
      $0.id == "dirty-job"
    }
    XCTAssertEqual(
      saved?.toJob().pay_period_history,
      [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)])
    XCTAssertEqual(saved?.toJob().payday_history, paydayHistory)
  }

  internal func testFailedStoreIsUntouchedAndReplacementRejectsEditsAndSyncState() async throws {
    let storeURL = try temporaryStoreURL()
    let originalBytes = Data("Unreadable store with offline data".utf8)
    try originalBytes.write(to: storeURL)

    let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
    XCTAssertTrue(store.isStorageUnavailable)
    XCTAssertEqual(try Data(contentsOf: storeURL), originalBytes)
    let context = store.mainContext
    context.insert(makeShift(id: "must-not-be-accepted", status: .dirty))
    XCTAssertThrowsError(try context.save())

    do {
      _ = try await store.storeActor.syncStateCopyCreatingIfNeeded(userId: userId)
      XCTFail("An unavailable store must reject sync state creation before pull or push")
    } catch {
      XCTAssertEqual(try Data(contentsOf: storeURL), originalBytes)
    }
  }

  private func temporaryStoreURL() throws -> URL {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try FileManager.default.removeItem(at: directory) }
    return directory.appendingPathComponent("default.store")
  }

  private func freshStoreHashes(for version: any VersionedSchema.Type) throws -> [String: Data] {
    let url = try temporaryStoreURL()
    try autoreleasepool {
      let schema = Schema(versionedSchema: version)
      _ = try ModelContainer(
        for: schema, configurations: [ModelConfiguration(schema: schema, url: url)])
    }
    return try modelHashes(at: url)
  }

  private func modelHashes(at url: URL) throws -> [String: Data] {
    let metadata = try NSPersistentStoreCoordinator.metadataForPersistentStore(
      ofType: NSSQLiteStoreType, at: url, options: nil)
    return try XCTUnwrap(metadata[NSStoreModelVersionHashesKey] as? [String: Data])
  }

  private var unversionedSchema: Schema {
    Schema([
      SchemaV1.LocalJob.self,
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
      LocalPendingFriendComposerDraft.self,
      LocalThread.self,
      LocalThreadState.self,
      LocalThreadFeedPlacement.self,
      LocalMessage.self,
      LocalMessageAttachment.self,
      LocalMessageReaction.self,
      LocalFriendMessagingSyncState.self,
    ])
  }

  private func writeVersionOneStore(at storeURL: URL, jobSnapshot: Data) throws {
    try autoreleasepool {
      let schema = Schema(versionedSchema: SchemaV1.self)
      let container = try ModelContainer(
        for: schema, configurations: [ModelConfiguration(schema: schema, url: storeURL)])
      let context = ModelContext(container)
      for (id, status) in [("dirty-job", SyncStatus.dirty), ("deleted-job", .pendingDelete)] {
        context.insert(
          SchemaV1.LocalJob(
            id: id, userId: userId, name: "Cafe", isDefault: false, sortOrder: 0, payrollDay: 20,
            serverUpdatedAt: Date(), serverRevision: 7, syncStatusRaw: status.rawValue,
            dirtyFields: Data(#"["payroll_day","name"]"#.utf8), lastSyncedSnapshot: jobSnapshot,
            localUpdatedAt: Date()))
      }
      let dirtyShift = makeShift(id: "dirty-shift", status: .dirty)
      dirtyShift.dirtyFieldKeys = [.note]
      context.insert(dirtyShift)
      try context.save()
    }
  }

  private func writeVersionTwoStore(
    at storeURL: URL, jobSnapshot: Data, paydayHistoryJSON: String?
  ) throws {
    try autoreleasepool {
      let schema = Schema(versionedSchema: SchemaV2.self)
      let container = try ModelContainer(
        for: schema, configurations: [ModelConfiguration(schema: schema, url: storeURL)])
      let context = ModelContext(container)
      for (id, status) in [("dirty-job", SyncStatus.dirty), ("deleted-job", .pendingDelete)] {
        let job = SchemaV2.LocalJob(
          id: id, userId: userId, name: "Cafe", isDefault: false, sortOrder: 0, payrollDay: 20,
          serverUpdatedAt: Date(), serverRevision: 8, syncStatusRaw: status.rawValue,
          dirtyFields: Data(#"["payroll_day","payday_history"]"#.utf8),
          lastSyncedSnapshot: jobSnapshot, localUpdatedAt: Date())
        job.paydayHistoryJSON = paydayHistoryJSON
        context.insert(job)
      }
      let dirtyShift = makeShift(id: "dirty-shift", status: .dirty)
      dirtyShift.dirtyFieldKeys = [.note]
      context.insert(dirtyShift)
      context.insert(
        LocalMessage(
          id: "queued-message", viewerUserId: userId, threadId: "thread", senderUserId: userId,
          messageTypeRaw: "text", body: "Queued offline", clientId: "offline-client-id",
          replyToMessageId: nil, createdAt: Date(), editedAt: nil, deletedAt: nil,
          sendStateRaw: FriendMessageSendState.sending.rawValue
        ))
      try context.save()
    }
  }

  private func writeUnversionedStore(at url: URL) throws {
    try autoreleasepool {
      let schema = unversionedSchema
      let configuration = ModelConfiguration(schema: schema, url: url)
      let container = try ModelContainer(for: schema, configurations: [configuration])
      let context = ModelContext(container)
      let dirtyShift = makeShift(id: "dirty-shift", status: .dirty)
      dirtyShift.dirtyFieldKeys = [.startTime, .note]
      context.insert(dirtyShift)
      context.insert(makeShift(id: "deleted-shift", status: .pendingDelete))
      context.insert(
        LocalMessage(
          id: "queued-message", viewerUserId: userId, threadId: "thread", senderUserId: userId,
          messageTypeRaw: "text", body: "Queued offline", clientId: "offline-client-id",
          replyToMessageId: nil, createdAt: Date(), editedAt: nil, deletedAt: nil,
          sendStateRaw: FriendMessageSendState.sending.rawValue
        ))
      context.insert(
        LocalPendingFriendComposerDraft(
          viewerUserId: userId, threadId: "thread", draftText: "Unsent draft",
          attachmentData: Data([1, 2, 3])
        ))
      context.insert(
        LocalSyncState(
          userId: userId, lastRevisionUserShifts: 91, lastRevisionJobs: 92
        ))
      try context.save()
    }
  }

  private func makeShift(id: String, status: SyncStatus) -> LocalUserShift {
    LocalUserShift(
      id: id, userId: userId, shiftDate: Date(), startTime: "09:00", endTime: "17:00",
      note: "Offline note", serverUpdatedAt: Date(), serverRevision: 41, syncStatus: status,
      lastSyncedSnapshot: savedSnapshot, localUpdatedAt: Date()
    )
  }
}
