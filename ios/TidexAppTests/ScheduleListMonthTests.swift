import XCTest

@testable import Tidex

final class ScheduleListMonthTests: XCTestCase {
  func testDecemberListExcludesCalendarGridDaysFromNovemberAndJanuary() {
    let month = ScheduleListMonth(year: 2_025, month: 12)

    XCTAssertTrue(month.contains("2025-12-01"))
    XCTAssertTrue(month.contains("2025-12-31"))
    XCTAssertFalse(month.contains("2025-11-30"))
    XCTAssertFalse(month.contains("2026-01-02"))
    XCTAssertFalse(month.contains("2024-12-01"))
  }

  func testLeapDayBelongsToFebruary() {
    let month = ScheduleListMonth(year: 2_024, month: 2)

    XCTAssertTrue(month.contains("2024-02-29"))
    XCTAssertFalse(month.contains("2024-03-01"))
  }

  func testMultiDayEventsRemainVisibleWhenTheyOverlapTheMonth() {
    let month = ScheduleListMonth(year: 2_025, month: 12)

    XCTAssertTrue(month.overlaps(start: "2025-11-30", end: "2025-12-01"))
    XCTAssertTrue(month.overlaps(start: "2025-12-31", end: "2026-01-02"))
    XCTAssertTrue(month.overlaps(start: "2025-11-01", end: "2026-01-31"))
    XCTAssertTrue(month.overlaps(start: "2025-12-15", end: "2025-12-15"))
  }

  func testEventsOnlyOnAdjacentCalendarDaysDoNotFillAnEmptyMonth() {
    let month = ScheduleListMonth(year: 2_025, month: 12)

    XCTAssertFalse(month.overlaps(start: "2025-11-28", end: "2025-11-30"))
    XCTAssertFalse(month.overlaps(start: "2026-01-01", end: "2026-01-04"))
  }

  func testWeekTotalsAndRowsKeepEachShiftInItsJobsCurrency() {
    let jobs = [
      TestFixtures.job(id: "kroner", isDefault: true, currency: "kr"),
      TestFixtures.job(id: "dollars", isDefault: false, currency: "$"),
    ]
    func shift(
      _ id: String, day: String, job: String?, gross: Double, tax: Double? = nil
    ) -> ShiftWithComputations {
      TestFixtures.computedShift(
        id: id, shiftDate: day, startTime: "08:00", endTime: "16:00", jobId: job, gross: gross,
        taxEnabled: tax != nil, taxPercentage: tax ?? 0)
    }
    // One week: a taxed and an untaxed shift in kroner, a dollar shift, and a shift an overlap
    // replaces.
    let shifts = [
      shift("default", day: "2026-03-02", job: nil, gross: 3_200, tax: 25),
      shift("untaxed", day: "2026-03-02", job: "kroner", gross: 600),
      shift("usd", day: "2026-03-03", job: "dollars", gross: 980),
      shift("replaced", day: "2026-03-04", job: "kroner", gross: 500),
    ]
    let schedule = ShiftsCalendarPresentation.build(
      shifts: shifts, year: 2_026, month: 3, jobs: jobs, currency: "kr",
      excludedFromTotalIds: ["replaced"])

    XCTAssertEqual(shifts.map(schedule.currency(of:)), ["kr", "kr", "$", "kr"])
    XCTAssertEqual(schedule.monthlyCurrencyAggregate.primary.currency, "kr")
    XCTAssertEqual(
      schedule.pay(of: shifts, in: "kr", excluding: ["replaced"]), 2_400 + 600, accuracy: 0.001,
      "After tax, as the rows below the total show it, and without the dollars")
    XCTAssertEqual(schedule.pay(of: shifts, in: "$", excluding: []), 980, accuracy: 0.001)
  }
}
