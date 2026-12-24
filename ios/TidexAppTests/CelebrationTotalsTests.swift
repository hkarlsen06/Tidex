import XCTest

@testable import Tidex

internal final class CelebrationTotalsTests: XCTestCase {
  private let endOfMonth: Date = Date.fromDateAndTime("2026-03-31", time: "18:00") ?? Date()

  /// Home adds up the main currency only, and the celebration sheet counts up to Home's total.
  internal func testTheSheetCountsToHomesTotalAndNeverAddsCurrencies() {
    let jobs: [Job] = [
      TestFixtures.job(id: "kroner", isDefault: true, currency: "kr"),
      TestFixtures.job(id: "dollars", isDefault: false, currency: "$"),
    ]
    let shifts: [ShiftWithComputations] = [
      TestFixtures.computedShift(
        id: "kr", shiftDate: "2026-03-02", startTime: "08:00", endTime: "16:00", gross: 5_000),
      TestFixtures.computedShift(
        id: "usd", shiftDate: "2026-03-03", startTime: "08:00", endTime: "16:00",
        jobId: "dollars", gross: 800),
    ]

    let earned = CelebrationDetector.earnedToDate(
      shifts: shifts, jobs: jobs, settings: UserSettings.defaults(for: "user-1"), month: 3,
      now: endOfMonth)

    XCTAssertEqual(earned.value, 5_000, accuracy: 0.001)
    XCTAssertEqual(earned.currency, "kr")
    XCTAssertEqual(CelebrationDetector.currency(of: shifts[0], jobs: jobs), "kr")
    XCTAssertEqual(
      CelebrationDetector.currency(of: shifts[1], jobs: jobs), "$",
      "the dollar shift's own amount is shown in dollars")
  }

  /// Home shows pay after tax as soon as one shift is taxed, whichever shift comes first.
  internal func testTheSheetUsesHomesTaxBasis() {
    let jobs: [Job] = [
      TestFixtures.job(id: "untaxed", isDefault: true),
      TestFixtures.job(id: "taxed", isDefault: false),
    ]
    let shifts: [ShiftWithComputations] = [
      TestFixtures.computedShift(
        id: "first", shiftDate: "2026-03-02", startTime: "08:00", endTime: "16:00",
        jobId: "untaxed", gross: 2_000),
      TestFixtures.computedShift(
        id: "second", shiftDate: "2026-03-03", startTime: "08:00", endTime: "16:00",
        jobId: "taxed", gross: 3_000, taxEnabled: true, taxPercentage: 30),
    ]

    let earned = CelebrationDetector.earnedToDate(
      shifts: shifts, jobs: jobs, settings: UserSettings.defaults(for: "user-1"), month: 3,
      now: endOfMonth)

    XCTAssertTrue(earned.taxEnabled)
    XCTAssertEqual(earned.value, 4_100, accuracy: 0.001)
  }

  deinit {
    // Required by SwiftLint for XCTestCase subclasses.
  }
}
