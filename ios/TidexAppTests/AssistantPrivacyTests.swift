import AppIntents
import XCTest

@testable import Tidex

/// Spotlight and Siri keep what the app gives them across sign-outs and account switches, so
/// they may only ever get the signed-in user's own data.
@MainActor
final class AssistantPrivacyTests: XCTestCase {
  private let userId = "user-1"
  private let now =
    Calendar.gregorianCurrent.date(
      from: DateComponents(year: 2_026, month: 11, day: 4, hour: 12)) ?? .distantPast
  private let jobs = [TestFixtures.job(id: "cafe", isDefault: true)]
  private var shifts: [ShiftWithComputations] {
    [
      TestFixtures.computedShift(
        id: "tomorrow", shiftDate: "2026-11-05", startTime: "22:00", endTime: "06:00",
        jobId: "cafe", gross: 1_600),
      TestFixtures.computedShift(
        id: "next-year", shiftDate: "2027-03-01", startTime: "09:00", endTime: "17:00",
        jobId: "cafe", gross: 1_600),
    ]
  }

  func testSpotlightGetsTheSignedInUsersShiftsInTheWindowAndActiveJobs() async {
    let index = RecordingIndex()

    await AssistantSpotlight.reindex(
      userId: userId, shifts: shifts, jobs: jobs, now: now, access: .user(id: userId),
      index: index)

    XCTAssertEqual(index.deletedTypes, ["ShiftEntity", "JobEntity"])
    XCTAssertEqual(index.indexed, ["ShiftEntity:tomorrow", "JobEntity:cafe"])
  }

  func testSpotlightSkipsUnchangedReindexAndReindexesAfterRemoveAll() async throws {
    let suiteName = "AssistantPrivacyTests.\(UUID().uuidString)"
    let store = try XCTUnwrap(UserDefaults(suiteName: suiteName))
    defer { store.removePersistentDomain(forName: suiteName) }

    let firstIndex = RecordingIndex()
    await AssistantSpotlight.reindex(
      userId: userId, shifts: shifts, jobs: jobs, now: now, access: .user(id: userId),
      index: firstIndex, digestStore: store)
    XCTAssertEqual(firstIndex.indexed, ["ShiftEntity:tomorrow", "JobEntity:cafe"])

    let secondIndex = RecordingIndex()
    await AssistantSpotlight.reindex(
      userId: userId, shifts: shifts, jobs: jobs, now: now, access: .user(id: userId),
      index: secondIndex, digestStore: store)
    XCTAssertTrue(secondIndex.deletedTypes.isEmpty)
    XCTAssertTrue(secondIndex.indexed.isEmpty)

    await AssistantSpotlight.removeAll(index: secondIndex, digestStore: store)
    let thirdIndex = RecordingIndex()
    await AssistantSpotlight.reindex(
      userId: userId, shifts: shifts, jobs: jobs, now: now, access: .user(id: userId),
      index: thirdIndex, digestStore: store)
    XCTAssertEqual(thirdIndex.indexed, ["ShiftEntity:tomorrow", "JobEntity:cafe"])
  }

  func testImpersonationEmptiesSpotlightAndIndexesNothing() async {
    let index = RecordingIndex()

    await AssistantSpotlight.reindex(
      userId: userId, shifts: shifts, jobs: jobs, now: now, access: .impersonating, index: index)

    XCTAssertEqual(index.deletedTypes, ["ShiftEntity", "JobEntity"])
    XCTAssertEqual(index.indexed, [])
  }

  func testARefreshForAnotherAccountIndexesNothing() async {
    for access: AssistantAccess in [.user(id: "user-2"), .signedOut] {
      let index = RecordingIndex()

      await AssistantSpotlight.reindex(
        userId: userId, shifts: shifts, jobs: jobs, now: now, access: access, index: index)

      XCTAssertEqual(index.indexed, [], "\(access)")
    }
  }

  func testSignOutRemovesEverythingTheAppIndexed() async {
    let index = RecordingIndex()

    await AssistantSpotlight.removeAll(index: index)

    XCTAssertTrue(index.deletedAll)
  }

  func testASlowCleanupDoesNotWipeTheNextSignInsItems() async {
    let index = RecordingIndex()
    index.holdsDeleteAll = true
    let queue = AssistantCleanupQueue()
    let cleanup = AssistantSpotlight.startRemoveAll(index: index, cleanupQueue: queue)

    // Returns while the cleanup is stuck, so the refresh that calls it can go on.
    await AssistantSpotlight.reindex(
      userId: userId, shifts: shifts, jobs: jobs, now: now, access: .user(id: userId),
      index: index, cleanupQueue: queue)
    XCTAssertEqual(index.indexed, [])

    index.releaseDeleteAll()
    await cleanup.value

    XCTAssertTrue(index.deletedAll)
    XCTAssertEqual(index.indexed, ["ShiftEntity:tomorrow", "JobEntity:cafe"])
  }

  func testSignOutRemovesDonatedJobActions() async throws {
    let donations = IntentDonationManager.shared
    let intent = AddShiftIntent(
      job: JobEntity(jobs[0]), date: now, start: now, end: now.addingTimeInterval(3_600))
    let identifier = try await donations.donate(intent: intent)

    await AssistantSpotlight.removeAll(index: RecordingIndex())

    let remaining = try await donations.deleteDonations(matching: .donationIdentifier(identifier))
    XCTAssertTrue(remaining.isEmpty, "Sign-out left a personal action in Siri's donation store")
  }

  func testImpersonatingAdminsAndSignedOutDevicesGetNoShifts() async {
    let access = [
      AssistantAccess(session: session(isImpersonating: true)),
      AssistantAccess(session: nil),
    ]
    XCTAssertEqual(access, [.impersonating, .signedOut])

    for access in access {
      do {
        _ = try await AssistantShifts.entities(access: access, now: now)
        XCTFail("\(access) must not read shifts")
      } catch let error as AssistantError {
        XCTAssertEqual(error, access == .impersonating ? .impersonating : .signedOut)
      } catch {
        XCTFail("Unexpected error \(error)")
      }
    }
    XCTAssertEqual(AssistantAccess(session: session(isImpersonating: false)), .user(id: userId))
  }

  func testSearchQueriesReturnNoSuggestionsOrMatchesWithoutPersonalAccess() async throws {
    for access: AssistantAccess in [.signedOut, .impersonating] {
      let shifts = ShiftEntityQuery(access: access)
      let jobs = JobEntityQuery(access: access)
      let friends = FriendEntityQuery(access: access)

      let suggestedJobs = try await jobs.suggestedEntities()
      let jobsByID = try jobs.entities(for: ["cafe"])
      let jobsByName = try jobs.entities(matching: "Café")
      let suggestedShifts = try await shifts.suggestedEntities()
      let matchingShifts = try await shifts.entities(for: ["tomorrow"])
      let suggestedFriends = try await friends.suggestedEntities()
      let friendsByID = try friends.entities(for: ["friend-1"])
      let friendsByName = try friends.entities(matching: "Sam")

      XCTAssertTrue(suggestedJobs.isEmpty)
      XCTAssertTrue(jobsByID.isEmpty)
      XCTAssertTrue(jobsByName.isEmpty)
      XCTAssertTrue(suggestedShifts.isEmpty)
      XCTAssertTrue(matchingShifts.isEmpty)
      XCTAssertTrue(suggestedFriends.isEmpty)
      XCTAssertTrue(friendsByID.isEmpty)
      XCTAssertTrue(friendsByName.isEmpty)
    }
  }

  private func session(isImpersonating: Bool) -> AuthSession {
    AuthSession(
      user: AuthUser(
        id: userId.uppercased(), email: nil, name: nil, avatarUrl: nil, role: "admin",
        termsAcceptedAt: nil, finishedOnboarding: true, isImpersonating: isImpersonating,
        actorId: "admin-1"),
      accessToken: "",
      expiresAt: 0,
      clerkSessionId: "session-1"
    )
  }
}

@MainActor
private final class RecordingIndex: AssistantSearchIndex {
  var indexed: [String] = []
  var deletedTypes: [String] = []
  var deletedAll = false
  var holdsDeleteAll = false
  private var heldDeleteAll: CheckedContinuation<Void, Never>?

  func releaseDeleteAll() {
    holdsDeleteAll = false
    heldDeleteAll?.resume()
    heldDeleteAll = nil
  }

  func indexAppEntities(_ appEntities: [some IndexedEntity], priority: Int) {
    indexed += appEntities.map { "\(type(of: $0)):\($0.id)" }
  }

  func deleteAppEntities<Entity: IndexedEntity>(ofType entityType: Entity.Type) {
    deletedTypes.append("\(entityType)")
  }

  func deleteAllSearchableItems() async {
    if holdsDeleteAll {
      await withCheckedContinuation { heldDeleteAll = $0 }
    }
    // A late delete also takes what was indexed before it finished.
    indexed = []
    deletedAll = true
  }
}
