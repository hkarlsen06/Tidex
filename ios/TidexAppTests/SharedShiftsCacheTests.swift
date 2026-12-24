import Foundation
import SwiftData
import XCTest

@testable import Tidex

/// The cached month of a friend's calendar, shown while the month loads and offline.
final class SharedShiftsCacheTests: XCTestCase {
  private let viewerId = "shared-shifts-cache-test-viewer"
  private var zoneKey: String { "friends.sharedCalendarCacheZone.\(viewerId)" }

  override func tearDown() {
    UserDefaults.standard.removeObject(forKey: zoneKey)
    super.tearDown()
  }

  func testMonthAFriendEmptiedReplacesTheCachedMonth() async throws {
    let schema = Schema([LocalSharedShift.self, LocalSharedShiftFetchRecord.self])
    let container = try ModelContainer(
      for: schema,
      configurations: [
        ModelConfiguration(schema: schema, isStoredInMemoryOnly: true, allowsSave: true)
      ])
    let store = LocalStoreActor(modelContainer: container)
    let viewerId = viewerId
    func save(_ shifts: [SharedShiftData]) async throws {
      try await store.saveSharedShifts(
        shifts, ownerId: "friend-1", viewerId: viewerId, showEarnings: true, year: 2_026, month: 3)
    }
    func cachedShiftIds() throws -> [String] {
      try ModelContext(container).fetch(FetchDescriptor<LocalSharedShift>()).map(\.shiftId)
    }

    try await save([makeShift()])
    XCTAssertEqual(try cachedShiftIds(), ["shift-1"])

    // The friend deleted the shift, and the server answers with an empty month.
    try await save([])

    XCTAssertEqual(try cachedShiftIds(), [])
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
