import XCTest

@testable import Tidex

final class ConflictExclusionTests: XCTestCase {
  func testEarningsTotalsPickTheCurrencyFromCountedShiftsOnly() {
    let jobs = [
      TestFixtures.job(id: "kroner", isDefault: true),
      TestFixtures.job(id: "dollars", isDefault: false, currency: "$"),
    ]
    let totals = EarningsTotals.compute(
      shiftsByMonth: [
        (
          month: 2,
          shifts: [
            TestFixtures.computedShift(
              id: "left-out", shiftDate: "2026-02-10", startTime: "09:00", endTime: "17:00",
              jobId: "kroner", gross: 1_600),
            TestFixtures.computedShift(
              id: "counted", shiftDate: "2026-02-10", startTime: "12:00", endTime: "16:00",
              jobId: "dollars", gross: 100),
          ]
        )
      ],
      jobs: jobs, fallbackCurrency: "kr", halfTaxMonth: nil, now: Date())

    XCTAssertEqual(totals.currency, "$")
    XCTAssertEqual(totals.totals.gross, 100, accuracy: 0.001)
  }

  @MainActor
  func testYourPayOnAFriendsCalendarCountsAnOverlapOnce() throws {
    let settings = try JSONDecoder().decode(
      UserSettings.self, from: Data(#"{"user_id":"user-1","theme":"system"}"#.utf8))
    let jobs = [
      TestFixtures.job(id: "a", isDefault: true), TestFixtures.job(id: "b", isDefault: false),
    ]

    let earnings = SharingViewModel.calculateUserEarningsByDate(
      shifts: [
        TestFixtures.shift(
          shiftDate: "2026-07-06", startTime: "08:00", endTime: "16:00", jobId: "a"),
        TestFixtures.shift(
          shiftDate: "2026-07-06", startTime: "12:00", endTime: "16:00", jobId: "b"),
      ],
      year: 2_026, month: 7, settings: settings,
      snapshots: jobs.map {
        TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false, jobId: $0.id)
      },
      jobs: jobs)

    XCTAssertEqual(try XCTUnwrap(earnings["2026-07-06"]).gross, 800, accuracy: 0.001)
  }

  @MainActor
  func testYourRepeatingShiftOnAFriendsCalendarPaysItsOwnJobsWage() async throws {
    let settings = try JSONDecoder().decode(
      UserSettings.self, from: Data(#"{"user_id":"user-1","theme":"system"}"#.utf8))
    // Mondays 08:00-16:00 on the second job.
    let recurring = RecurringShiftRow(
      id: "series", user_id: "user-1", job_id: "second", start_time: "08:00", end_time: "16:00",
      repeat_interval_weeks: 0, selected_days: ["1": "2026-07-06"], end_condition: nil,
      exclusions: nil)

    let result = await SharingViewModel.computeUserShiftsForMonthOffMain(
      .init(
        userId: "user-1", year: 2_026, month: 7,
        visibleRange: Date.visibleCalendarRange(year: 2_026, month: 7),
        monthsInVisibleRange: [(year: 2_026, month: 7)],
        shifts: [], recurringShifts: [recurring], settings: settings,
        snapshots: [
          TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false, jobId: "default"),
          TestFixtures.wageSnapshot(hourlyWage: 300, breakEnabled: false, jobId: "second"),
        ],
        jobs: [
          TestFixtures.job(id: "default", isDefault: true),
          TestFixtures.job(id: "second", isDefault: false),
        ]))

    XCTAssertEqual(try XCTUnwrap(result.earningsByDate["2026-07-06"]).gross, 2_400, accuracy: 0.001)
  }

  func testAnalyzeExcludesHigherGrossShiftInOverlapCluster() {
    let keep = TestFixtures.computedShift(
      id: "keep",
      shiftDate: "2026-02-10",
      startTime: "09:00",
      endTime: "17:00",
      gross: 1_000
    )
    let exclude = TestFixtures.computedShift(
      id: "exclude",
      shiftDate: "2026-02-10",
      startTime: "12:00",
      endTime: "16:00",
      gross: 2_000
    )
    let separate = TestFixtures.computedShift(
      id: "separate",
      shiftDate: "2026-02-10",
      startTime: "18:00",
      endTime: "20:00",
      gross: 500
    )

    let analysis = ConflictExclusion.analyze(shifts: [keep, exclude, separate])

    XCTAssertEqual(analysis.excludedIds, Set(["exclude"]))
    XCTAssertEqual(analysis.conflictingIds, Set(["keep", "exclude"]))
    XCTAssertEqual(analysis.conflictDates, Set(["2026-02-10"]))
  }

  func testCopyConflictsWithTheNightShiftFromTheDayBeforeTheMonth() throws {
    let recurring = try JSONDecoder().decode(
      RecurringShiftRow.self,
      from: Data(
        """
        {"id": "r", "user_id": "u", "start_time": "22:00", "end_time": "06:00",
         "repeat_interval_weeks": 0, "selected_days": {"1": "2026-08-31"}}
        """.utf8))

    let conflicts = ShiftConflictDetector.detectConflicts(
      dates: ["2026-09-01"], startTime: "05:00:00", endTime: "09:00:00",
      existingShifts: [], existingRecurringShifts: [recurring])

    XCTAssertEqual(conflicts, ["2026-09-01"])
  }

  func testShiftsThatOnlyTouchDoNotConflict() {
    let first = TestFixtures.computedShift(
      id: "first",
      shiftDate: "2026-02-11",
      startTime: "09:00",
      endTime: "12:00",
      gross: 500
    )
    let second = TestFixtures.computedShift(
      id: "second",
      shiftDate: "2026-02-11",
      startTime: "12:00",
      endTime: "15:00",
      gross: 500
    )

    XCTAssertTrue(ConflictExclusion.analyze(shifts: [first, second]).conflictingIds.isEmpty)
  }
}
