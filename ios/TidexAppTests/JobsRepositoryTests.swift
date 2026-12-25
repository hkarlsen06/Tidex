import Foundation
import SwiftData
import XCTest

@testable import Tidex

final class JobsRepositoryTests: XCTestCase {
  // MARK: - upsertJob as a SwiftData unique-attribute upsert

  private func makeJobStoreActor() throws -> LocalStoreActor {
    let container = try TestFixtures.inMemoryContainer()
    return LocalStoreActor(modelContainer: container)
  }

  private static func makeTestJob(
    id: String,
    name: String,
    sortOrder: Int,
    updatedAt: Date
  ) -> LocalJob {
    LocalJob(
      id: id,
      userId: "user-1",
      name: name,
      isDefault: false,
      sortOrder: sortOrder,
      serverUpdatedAt: updatedAt,
      serverRevision: 1,
      lastSyncedSnapshot: Data(),
      localUpdatedAt: updatedAt
    )
  }

  func testInsertingAJobTwiceBeforeSaveKeepsTheFirstRow() async throws {
    let store = try makeJobStoreActor()
    let first = Self.makeTestJob(
      id: "job-1", name: "First", sortOrder: 0, updatedAt: Date(timeIntervalSince1970: 1))
    let second = Self.makeTestJob(
      id: "job-1", name: "Second", sortOrder: 1, updatedAt: Date(timeIntervalSince1970: 2))

    try await store.insertJobIfMissing(first)
    try await store.insertJobIfMissing(second)
    try await store.save()

    let jobs = try await store.allJobCopies(userId: "user-1")
    XCTAssertEqual(jobs.count, 1)
    XCTAssertEqual(jobs.first?.name, "First")
    XCTAssertEqual(jobs.first?.sortOrder, 0)
  }
}
