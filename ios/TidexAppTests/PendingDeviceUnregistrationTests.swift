import XCTest

@testable import Tidex

/// A sign-out without a connection leaves the phone registered for pushes. The removal is
/// stored and sent again later, without a session.
final class PendingDeviceUnregistrationTests: XCTestCase {
  private var defaults: UserDefaults!
  private let suiteName = "PendingDeviceUnregistrationTests"
  private let pending = PendingDeviceUnregistration(
    deviceId: "device-1", apnsToken: "token-1", clerkSessionId: "sess_1")

  override func setUp() {
    super.setUp()
    defaults = UserDefaults(suiteName: suiteName)
    defaults.removePersistentDomain(forName: suiteName)
  }

  override func tearDown() {
    defaults.removePersistentDomain(forName: suiteName)
    super.tearDown()
  }

  func testRemovalIsSentAgainUntilTheServerAnswers() async {
    pending.remember(in: defaults)
    var sent: [PendingDeviceUnregistration] = []

    // Still offline: the call fails and the removal stays stored.
    await PendingDeviceUnregistration.retry(in: defaults) { _ in
      throw URLError(.notConnectedToInternet)
    }
    await PendingDeviceUnregistration.retry(in: defaults) { sent.append($0) }
    // Nothing is left to send after the server has answered.
    await PendingDeviceUnregistration.retry(in: defaults) { sent.append($0) }

    XCTAssertEqual(sent, [pending])
    XCTAssertNil(PendingDeviceUnregistration.stored(in: defaults))
  }

  func testSigningInAgainCancelsTheRemoval() async {
    pending.remember(in: defaults)
    var sent: [PendingDeviceUnregistration] = []

    // What a successful registration after sign-in does.
    PendingDeviceUnregistration.clear(in: defaults)
    await PendingDeviceUnregistration.retry(in: defaults) { sent.append($0) }

    XCTAssertEqual(sent, [])
  }
}
