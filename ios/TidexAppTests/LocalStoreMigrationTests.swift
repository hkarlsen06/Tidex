import CoreData
import SwiftData
import XCTest

@testable import Tidex

@MainActor
internal final class LocalStoreMigrationTests: XCTestCase {
  private let userId = "migration-user"

  internal func testVersionOneStoreGainsEmptyPaydayHistoryAndKeepsWrites() throws {
    let storeURL = try temporaryStoreURL()
    try writeVersionOneJob(at: storeURL)
    let history = [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)]

    try autoreleasepool {
      let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
      XCTAssertFalse(store.isStorageUnavailable)
      let context = store.mainContext
      let job = try XCTUnwrap(context.fetch(FetchDescriptor<LocalJob>()).first)
      XCTAssertNil(job.paydayHistoryJSON)
      XCTAssertEqual(job.toJob().payday_history, [])

      job.paydayHistoryJSON = history.paydayHistoryStorageJSON
      try context.save()
    }

    XCTAssertEqual(try modelHashes(at: storeURL), try freshStoreHashes(for: SchemaV3.self))
    let reopened = LocalStore(configuration: ModelConfiguration(url: storeURL))
    let saved = try reopened.mainContext.fetch(FetchDescriptor<LocalJob>()).first
    XCTAssertEqual(saved?.toJob().payday_history, history)
  }

  internal func testVersionTwoStoreGainsEmptyPayPeriodHistoryAndKeepsWrites() throws {
    let storeURL = try temporaryStoreURL()
    try writeVersionTwoJob(at: storeURL)
    let history = [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)]

    try autoreleasepool {
      let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
      XCTAssertFalse(store.isStorageUnavailable)
      let context = store.mainContext
      let job = try XCTUnwrap(context.fetch(FetchDescriptor<LocalJob>()).first)
      XCTAssertNil(job.payPeriodHistoryJSON)
      XCTAssertEqual(job.toJob().pay_period_history, [])

      job.payPeriodHistoryJSON = history.payPeriodHistoryStorageJSON
      try context.save()
    }

    XCTAssertEqual(try modelHashes(at: storeURL), try freshStoreHashes(for: SchemaV3.self))
    let reopened = LocalStore(configuration: ModelConfiguration(url: storeURL))
    let saved = try reopened.mainContext.fetch(FetchDescriptor<LocalJob>()).first
    XCTAssertEqual(saved?.toJob().pay_period_history, history)
  }

  internal func testFailedStoreIsUntouchedAndReplacementRejectsEditsAndSyncState() async throws {
    let storeURL = try temporaryStoreURL()
    let originalBytes = Data("Unreadable store with offline data".utf8)
    try originalBytes.write(to: storeURL)

    let store = LocalStore(configuration: ModelConfiguration(url: storeURL))
    XCTAssertTrue(store.isStorageUnavailable)
    XCTAssertEqual(try Data(contentsOf: storeURL), originalBytes)
    let context = store.mainContext
    context.insert(
      LocalUserShift(
        id: "must-not-be-accepted", userId: userId, shiftDate: Date(), startTime: "09:00",
        endTime: "17:00", note: nil, serverUpdatedAt: Date(), serverRevision: 1,
        syncStatus: .dirty, lastSyncedSnapshot: Data(), localUpdatedAt: Date()))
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

  private func writeVersionOneJob(at storeURL: URL) throws {
    try autoreleasepool {
      let schema = Schema(versionedSchema: SchemaV1.self)
      let container = try ModelContainer(
        for: schema, configurations: [ModelConfiguration(schema: schema, url: storeURL)])
      let context = ModelContext(container)
      context.insert(
        SchemaV1.LocalJob(
          id: "job", userId: userId, name: "Cafe", isDefault: false, sortOrder: 0,
          payrollDay: 20, serverUpdatedAt: Date(), serverRevision: 7,
          syncStatusRaw: SyncStatus.clean.rawValue, dirtyFields: Data("[]".utf8),
          lastSyncedSnapshot: Data(), localUpdatedAt: Date()))
      try context.save()
    }
  }

  private func writeVersionTwoJob(at storeURL: URL) throws {
    try autoreleasepool {
      let schema = Schema(versionedSchema: SchemaV2.self)
      let container = try ModelContainer(
        for: schema, configurations: [ModelConfiguration(schema: schema, url: storeURL)])
      let context = ModelContext(container)
      context.insert(
        SchemaV2.LocalJob(
          id: "job", userId: userId, name: "Cafe", isDefault: false, sortOrder: 0,
          payrollDay: 20, serverUpdatedAt: Date(), serverRevision: 8,
          syncStatusRaw: SyncStatus.clean.rawValue, dirtyFields: Data("[]".utf8),
          lastSyncedSnapshot: Data(), localUpdatedAt: Date()))
      try context.save()
    }
  }
}
