import XCTest

@testable import Tidex

/// A pay period change applies from a chosen pay period. Earlier windows keep the period they had.
final class PayPeriodHistoryTests: XCTestCase {
  private static let sixteenth = PayPeriod.monthly(startDay: 16, payoutMonthOffset: 0)
  private static let twoWeekly = PayPeriod.biweekly(anchorEnd: "2026-11-08", payoutDelayDays: 4)

  /// Calendar months until October 2026, then the 16th to the 15th from November.
  private static let movedToSixteenth = PayPeriodTimeline.always(.calendarMonth)
    .changingPayPeriod(to: sixteenth, afterWindowEnding: "2026-10-31")

  private func schedule(_ periods: PayPeriodTimeline, payrollDay: Int = 20) -> PayoutSchedule {
    PayoutSchedule(periods: periods, payrollDay: payrollDay, paydayHistory: [])
  }

  private func paid(_ schedule: PayoutSchedule, _ year: Int, _ month: Int) -> [String] {
    schedule.windows(paidInYear: year, month: month).map {
      "\($0.start)..\($0.end) -> \($0.payoutDate)"
    }
  }

  private func assertEveryDayPaidOnce(
    _ schedule: PayoutSchedule, from: String, through: String,
    file: StaticString = #filePath, line: UInt = #line
  ) {
    guard let first = PayPeriodCalendar.components(from) else { return XCTFail("bad date") }
    var month = (year: first.year, month: first.month)
    var windows: [PayWindow] = []
    for _ in 0..<14 {
      windows += schedule.windows(paidInYear: month.year, month: month.month)
      month = PayPeriodCalendar.nextYearMonth(from: month)
    }
    var day = from
    while day <= through {
      let owners = windows.filter { $0.contains(day) }
      XCTAssertEqual(
        owners.count, 1, "\(day) is in \(owners.count) paid windows", file: file, line: line)
      XCTAssertEqual(owners.first, schedule.window(containing: day), day, file: file, line: line)
      day = PayPeriodCalendar.adding(days: 1, to: day) ?? through + "+"
    }
  }

  func testEarlierPeriodsKeepTheirPayoutAfterAChange() {
    let moved = schedule(Self.movedToSixteenth)

    XCTAssertEqual(moved.payoutDate(for: "2026-10-10"), "2026-11-20")
    XCTAssertEqual(schedule(.always(Self.sixteenth)).payoutDate(for: "2026-10-10"), "2026-10-20")
    XCTAssertEqual(moved.payoutDate(for: "2026-11-16"), "2026-12-20")
  }

  func testTheFirstNewPeriodRunsToTheNewPeriodsNextEndAndIsPaidLikeAWholePeriod() {
    let moved = schedule(Self.movedToSixteenth)

    XCTAssertEqual(
      moved.window(containing: "2026-11-05"),
      PayWindow(start: "2026-11-01", end: "2026-11-15", payoutDate: "2026-11-20"))
    XCTAssertEqual(
      paid(moved, 2_026, 11),
      [
        "2026-10-01..2026-10-31 -> 2026-11-20",
        "2026-11-01..2026-11-15 -> 2026-11-20",
      ])
    XCTAssertEqual(paid(moved, 2_026, 10), ["2026-09-01..2026-09-30 -> 2026-10-20"])
    XCTAssertEqual(paid(moved, 2_026, 12), ["2026-11-16..2026-12-15 -> 2026-12-20"])
    assertEveryDayPaidOnce(moved, from: "2026-06-01", through: "2027-03-31")
  }

  func testMovingToCalendarMonthsPaysTheRestOfTheMonthWithThatMonth() {
    let moved = schedule(
      PayPeriodTimeline.always(Self.sixteenth)
        .changingPayPeriod(to: .calendarMonth, afterWindowEnding: "2026-10-15"))

    XCTAssertEqual(moved.payoutDate(for: "2026-10-10"), "2026-10-20")
    XCTAssertEqual(
      moved.window(containing: "2026-10-20"),
      PayWindow(start: "2026-10-16", end: "2026-10-31", payoutDate: "2026-11-20"))
    XCTAssertEqual(moved.payoutDate(for: "2026-11-05"), "2026-12-20")
    assertEveryDayPaidOnce(moved, from: "2026-06-01", through: "2027-03-31")
  }

  func testMovingToTwoWeeklyPeriodsCanPayTheFirstNewPeriodBeforeTheLastOldOne() {
    let moved = schedule(
      PayPeriodTimeline.always(.calendarMonth)
        .changingPayPeriod(to: Self.twoWeekly, afterWindowEnding: "2026-10-31"))

    XCTAssertEqual(
      paid(moved, 2_026, 11),
      [
        "2026-10-01..2026-10-31 -> 2026-11-20",
        "2026-11-01..2026-11-08 -> 2026-11-12",
        "2026-11-09..2026-11-22 -> 2026-11-26",
      ])
    assertEveryDayPaidOnce(moved, from: "2026-06-01", through: "2027-03-31")
  }

  func testStepsBetweenWindowsCrossAChange() throws {
    let moved = schedule(Self.movedToSixteenth)
    let october = try XCTUnwrap(moved.window(containing: "2026-10-31"))
    let firstNew = try XCTUnwrap(moved.nextWindow(after: october))

    XCTAssertEqual(firstNew.start, "2026-11-01")
    XCTAssertEqual(moved.previousWindow(before: firstNew), october)
    XCTAssertEqual(moved.nextWindow(after: firstNew)?.start, "2026-11-16")
  }

  func testADateInsideAWindowEndsTheOldPeriodWithThatWindow() {
    XCTAssertEqual(
      PayPeriodTimeline.always(.calendarMonth)
        .changingPayPeriod(to: Self.sixteenth, afterWindowEnding: "2026-10-20"),
      Self.movedToSixteenth)
    XCTAssertEqual(
      Self.movedToSixteenth.history,
      [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)])
  }

  func testNoDateAppliesThePeriodToEveryWindow() {
    XCTAssertEqual(
      Self.movedToSixteenth.changingPayPeriod(to: Self.twoWeekly, afterWindowEnding: nil),
      .always(Self.twoWeekly))
  }

  func testAChangeBeforeALaterChangeReplacesIt() {
    let twice = Self.movedToSixteenth
      .changingPayPeriod(to: Self.twoWeekly, afterWindowEnding: "2027-01-15")
    let replaced = twice.changingPayPeriod(to: .calendarMonth, afterWindowEnding: "2026-11-15")

    XCTAssertEqual(
      replaced,
      PayPeriodTimeline(
        current: .calendarMonth,
        history: [
          PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth),
          PayPeriodChange(lastWindowEnd: "2026-11-15", payPeriod: Self.sixteenth),
        ]))
  }

  func testChangingBackKeepsTheStretchBetween() {
    let back = Self.movedToSixteenth
      .changingPayPeriod(to: .calendarMonth, afterWindowEnding: "2027-01-15")
    let moved = schedule(back)

    XCTAssertEqual(moved.payoutDate(for: "2026-10-10"), "2026-11-20")
    XCTAssertEqual(moved.payoutDate(for: "2026-12-10"), "2026-12-20")
    XCTAssertEqual(
      moved.window(containing: "2027-01-20"),
      PayWindow(start: "2027-01-16", end: "2027-01-31", payoutDate: "2027-02-20"))
    assertEveryDayPaidOnce(moved, from: "2026-06-01", through: "2027-05-31")
  }

  func testChangingBackFromTheSameWindowRemovesTheChange() {
    XCTAssertEqual(
      Self.movedToSixteenth.changingPayPeriod(
        to: .calendarMonth, afterWindowEnding: "2026-10-31"),
      .always(.calendarMonth))
  }

  func testAHistoryEntryWithTheNextStretchsPeriodIsDropped() {
    XCTAssertEqual(
      PayPeriodTimeline(
        current: .calendarMonth,
        history: [PayPeriodChange(lastWindowEnd: "2026-10-31", payPeriod: .calendarMonth)]),
      .always(.calendarMonth))
  }

  func testAPaydayChangeAtThePeriodChangeKeepsOldPayoutsOnTheOldDay() {
    let payday = PaydayTimeline(payrollDay: 20, history: [])
      .changingPayday(
        to: 25, fromFirstWindowOnOrAfter: "2026-11-01", periods: Self.movedToSixteenth)
    let moved = PayoutSchedule(
      periods: Self.movedToSixteenth, payrollDay: payday.payrollDay,
      paydayHistory: payday.history)

    XCTAssertEqual(payday.history, [PaydayChange(lastWindowEnd: "2026-10-31", payrollDay: 20)])
    XCTAssertEqual(moved.payoutDate(for: "2026-10-10"), "2026-11-20")
    XCTAssertEqual(moved.payoutDate(for: "2026-11-05"), "2026-11-25")
    XCTAssertEqual(moved.payoutDate(for: "2026-11-20"), "2026-12-25")
    XCTAssertEqual(
      payday.changes(periods: Self.movedToSixteenth).map(\.firstWindowStart), ["2026-11-01"])
  }

  func testAPaydayRecordedBeforeAPeriodChangeStillPaysItsWindows() {
    let moved = PayoutSchedule(
      periods: Self.movedToSixteenth, payrollDay: 20,
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 10)])

    XCTAssertEqual(moved.payoutDate(for: "2026-08-10"), "2026-09-10")
    XCTAssertEqual(moved.payoutDate(for: "2026-09-10"), "2026-10-20")
    XCTAssertEqual(moved.payoutDate(for: "2026-11-05"), "2026-11-20")
    assertEveryDayPaidOnce(moved, from: "2026-06-01", through: "2027-03-31")
  }

  func testTheFirstUnpaidPeriodAndTaxStartFollowTheChange() {
    let moved = schedule(Self.movedToSixteenth)

    XCTAssertEqual(moved.firstUnpaidWindow(today: "2026-11-18")?.start, "2026-10-01")
    XCTAssertEqual(moved.taxChangeStart(today: "2026-11-18"), "2026-11-18")
    XCTAssertEqual(moved.firstUnpaidWindow(today: "2026-11-21")?.start, "2026-11-16")
  }

  func testTwoWeeksPaidBeforeTheLastMonthLeaveTheChangeableStretchAfterThem() {
    let moved = schedule(
      PayPeriodTimeline.always(.calendarMonth)
        .changingPayPeriod(to: Self.twoWeekly, afterWindowEnding: "2026-10-31"))

    XCTAssertEqual(moved.firstUnpaidWindow(today: "2026-11-10")?.start, "2026-10-01")
    XCTAssertEqual(moved.firstUnpaidWindow(today: "2026-11-14")?.start, "2026-11-09")
    XCTAssertEqual(moved.taxChangeStart(today: "2026-11-10"), "2026-11-10")
  }

  func testAJobReadsItsPayPeriodHistoryAndDropsAnUnreadableOne() throws {
    let calendarJSON = #"{"type": "monthly", "startDay": 1, "payoutMonthOffset": 1}"#
    func decode(until: String, period: String) throws -> Job {
      let json = """
        {"id": "j", "user_id": "u", "name": "Store", "is_default": true, "sort_order": 0,
         "payroll_day": 20,
         "pay_period": {"type": "monthly", "startDay": 16, "payoutMonthOffset": 0},
         "pay_period_history": [{"until": "\(until)", "pay_period": \(period)}]}
        """
      return try JSONDecoder().decode(Job.self, from: Data(json.utf8))
    }
    let job = try decode(until: "2026-10-31", period: calendarJSON)

    XCTAssertEqual(PayPeriodTimeline(job: job), Self.movedToSixteenth)
    XCTAssertEqual(
      PayoutSchedule(job: job, fallbackPayrollDay: 1).payoutDate(for: "2026-10-10"), "2026-11-20")
    XCTAssertEqual(
      try decode(until: "2026-10-31", period: #"{"type": "weekly"}"#).pay_period_history, [])
    XCTAssertEqual(try decode(until: "2026-11-31", period: calendarJSON).pay_period_history, [])
  }
}
