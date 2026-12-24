import XCTest

@testable import Tidex

final class SignedOutStoreOwnerTests: XCTestCase {
  @MainActor
  func testTheLocalStoresOwnerIsStillKnownAfterClerkDropsTheSession() async throws {
    let suite = "SignedOutStoreOwnerTests.\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let user = AuthUser(
      id: "Known-User", email: nil, name: nil, avatarUrl: nil, role: nil, termsAcceptedAt: nil,
      finishedOnboarding: true, isImpersonating: false, actorId: "Known-User")
    let writer = AuthSessionManager(
      activeSessionId: { "session" }, activeClerkUserId: { "clerk-user" }, defaults: defaults,
      lookupUser: { user }
    )
    _ = try await writer.currentUser(clerkUserId: "clerk-user", sessionId: "session")

    // The next launch shows the terms screen, and the server revokes the session there.
    let revoked = AuthSessionManager(
      activeSessionId: { nil }, activeClerkUserId: { nil }, defaults: defaults,
      lookupUser: { throw AuthSessionManagerError.notSignedIn }
    )
    XCTAssertNil(revoked.localSession())
    let owner = AppCoordinator.signOutUserId(
      current: nil, local: nil, offlineFallback: { revoked.lastResolvedUserId })
    XCTAssertEqual(owner, "known-user")
    // A different account signing in next is told apart from the owner, so the store is wiped.
    XCTAssertTrue(
      AppCoordinator.shouldWipeRetainedData(retainedUserId: owner, sessionUserId: "someone-else"))

    revoked.clearCachedUser()
    XCTAssertNil(revoked.lastResolvedUserId)
  }
}
