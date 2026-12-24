import Foundation
import XCTest

@testable import Tidex

/// What the Friends widgets read from the App Group after the Friends tab refreshes.
@MainActor
final class FriendsWidgetStorageTests: XCTestCase {
  private let keys = [WidgetAppGroup.friendSharersKey, WidgetAppGroup.friendShiftsKey]
  private var savedValues: [String: String] = [:]

  override func setUp() async throws {
    try await super.setUp()
    let defaults = try XCTUnwrap(WidgetAppGroup.sharedUserDefaults())
    for key in keys {
      savedValues[key] = defaults.string(forKey: key)
    }
  }

  override func tearDown() async throws {
    let defaults = WidgetAppGroup.sharedUserDefaults()
    for key in keys {
      if let value = savedValues[key] {
        defaults?.set(value, forKey: key)
      } else {
        defaults?.removeObject(forKey: key)
      }
    }
    try await super.tearDown()
  }

  func testLastFriendWhoStopsSharingLeavesTheWidgets() async throws {
    let friend = SharedUser(
      id: "friend-1",
      email: nil,
      phone: nil,
      firstName: "Kari",
      profilePictureUrl: nil,
      oauthAvatarUrl: nil,
      sharedAt: "2026-01-01T00:00:00Z",
      showEarnings: true,
      hidden: false
    )
    let preview = SharerShiftPreview(
      sharerId: friend.id, shift: makeShift(), status: .upcoming, showEarnings: true,
      currency: "NOK")
    NativeWidgetStorage.updateFriendWidgetStorage(sharers: [friend], previews: [preview])
    XCTAssertEqual(try storedSharerIds(), ["friend-1"])
    XCTAssertEqual(try storedShiftOwnerIds(), ["friend-1"])

    // The friend stops sharing, and the next Friends tab refresh returns nobody.
    let viewModel = SharingViewModel(currentUserId: "widget-storage-test-viewer")
    await viewModel.applyFriendsTabBootstrap(
      FriendsTabBootstrapData(sharers: [], friends: [], blockedFriends: [], previews: []))

    XCTAssertEqual(try storedSharerIds(), [])
    XCTAssertEqual(try storedShiftOwnerIds(), [])
  }

  private func storedSharerIds() throws -> [String] {
    try stored([WidgetSharer].self, WidgetAppGroup.friendSharersKey).map(\.id)
  }

  private func storedShiftOwnerIds() throws -> [String] {
    try stored([StoredFriendShift].self, WidgetAppGroup.friendShiftsKey).map(\.sharerId)
  }

  private func stored<T: Decodable>(_: T.Type, _ key: String) throws -> T {
    let json = try XCTUnwrap(WidgetAppGroup.sharedUserDefaults()?.string(forKey: key))
    return try JSONDecoder().decode(T.self, from: Data(json.utf8))
  }

  private func makeShift() -> SharedShiftData {
    SharedShiftData(
      id: "shift-1",
      user_id: "friend-1",
      job_id: nil,
      job_name: nil,
      job_color: nil,
      shift_date: "2026-03-12",
      start_time: "08:00",
      end_time: "16:00",
      computed: SharedShiftComputed(
        id: "shift-1",
        durationHours: 8,
        paidHours: 8,
        basePay: 1_000,
        supplementPay: 0,
        gross: 1_000,
        breakAudit: SharedBreakAudit(
          method: .none,
          thresholdHours: 0,
          deductedHours: 0,
          source: .none,
          appliedPauseWindows: nil,
          notes: []
        )
      ),
      tax_enabled: nil,
      tax_percentage: nil,
      custom_pause_windows: nil,
      custom_supplements: nil,
      recurring_id: nil,
      recurring_anchor_weekday: nil,
      ownerTimeZone: "UTC"
    )
  }
}
