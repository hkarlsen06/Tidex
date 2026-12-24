import XCTest

@testable import Tidex

internal final class PayPeriodTests: XCTestCase {
  // MARK: - Monthly

  internal func testCalendarMonthIsPaidTheMonthAfter() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 20, paydayHistory: [])

    XCTAssertEqual(
      schedule.window(containing: "2026-09-10"),
      PayWindow(start: "2026-09-01", end: "2026-09-30", payoutDate: "2026-10-20"))
    XCTAssertEqual(schedule.payoutDate(for: "2026-12-31"), "2027-01-20")
  }

  internal func testCalendarMonthClampsPaydayToShortMonths() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 31, paydayHistory: [])

    XCTAssertEqual(schedule.payoutDate(for: "2027-01-10"), "2027-02-28")
  }

  internal func testMidMonthPeriodPaidTheSameMonth() {
    let schedule = PayoutSchedule(
      periods: .always(.monthly(startDay: 16, payoutMonthOffset: 0)), payrollDay: 25,
      paydayHistory: [])

    XCTAssertEqual(
      schedule.window(containing: "2026-09-15"),
      PayWindow(start: "2026-08-16", end: "2026-09-15", payoutDate: "2026-09-25"))
    XCTAssertEqual(
      schedule.window(containing: "2026-09-16"),
      PayWindow(start: "2026-09-16", end: "2026-10-15", payoutDate: "2026-10-25"))
    XCTAssertEqual(
      schedule.window(containing: "2026-12-20"),
      PayWindow(start: "2026-12-16", end: "2027-01-15", payoutDate: "2027-01-25"))
  }

  internal func testMidMonthPeriodPaidTheMonthAfter() {
    let schedule = PayoutSchedule(
      periods: .always(.monthly(startDay: 16, payoutMonthOffset: 1)), payrollDay: 12,
      paydayHistory: [])

    XCTAssertEqual(schedule.payoutDate(for: "2026-09-10"), "2026-10-12")
    XCTAssertEqual(
      schedule.windows(paidInYear: 2_026, month: 10),
      [PayWindow(start: "2026-08-16", end: "2026-09-15", payoutDate: "2026-10-12")])
  }

  internal func testSameMonthPaydayBeforePeriodEndMovesToNextMonth() {
    let schedule = PayoutSchedule(
      periods: .always(.monthly(startDay: 28, payoutMonthOffset: 0)), payrollDay: 10,
      paydayHistory: [])

    XCTAssertEqual(
      schedule.window(containing: "2026-09-29"),
      PayWindow(start: "2026-09-28", end: "2026-10-27", payoutDate: "2026-11-10"))
    XCTAssertEqual(
      schedule.windows(paidInYear: 2_026, month: 11),
      [PayWindow(start: "2026-09-28", end: "2026-10-27", payoutDate: "2026-11-10")])
    XCTAssertFalse(PayoutSchedule.canPayInEndMonth(startDay: 28, payrollDay: 10))
    XCTAssertTrue(PayoutSchedule.canPayInEndMonth(startDay: 16, payrollDay: 25))
  }

  internal func testMonthlyWindowsPaidInMonthMatchWindowContainingDay() throws {
    let schedules = [
      PayoutSchedule(periods: .always(.calendarMonth), payrollDay: 20, paydayHistory: []),
      PayoutSchedule(
        periods: .always(.monthly(startDay: 16, payoutMonthOffset: 0)), payrollDay: 25,
        paydayHistory: []),
      PayoutSchedule(
        periods: .always(.monthly(startDay: 21, payoutMonthOffset: 1)), payrollDay: 5,
        paydayHistory: []),
    ]
    for schedule in schedules {
      for month in 1...12 {
        let windows = schedule.windows(paidInYear: 2_026, month: month)
        XCTAssertEqual(windows.count, 1)
        let window = try XCTUnwrap(windows.first)
        XCTAssertEqual(schedule.window(containing: window.start), window)
        XCTAssertEqual(schedule.window(containing: window.end), window)
        XCTAssertEqual(window.payoutMonth, month)
      }
    }
  }

  private static let sixteenth = PayPeriod.monthly(startDay: 16, payoutMonthOffset: 0)

  private func paid(_ schedule: PayoutSchedule, _ year: Int, _ month: Int) -> [String] {
    schedule.windows(paidInYear: year, month: month).map {
      "\($0.start)..\($0.end) -> \($0.payoutDate)"
    }
  }

  private func assertEveryDayPaidOnce(
    _ schedule: PayoutSchedule, file: StaticString = #filePath, line: UInt = #line
  ) {
    let months = (0..<10).map { (year: 2_026 + (5 + $0) / 12, month: (5 + $0) % 12 + 1) }
    let windows = months.flatMap { schedule.windows(paidInYear: $0.year, month: $0.month) }
    var day = "2026-07-01"
    while day <= "2026-12-31" {
      let owners = windows.filter { $0.contains(day) }
      XCTAssertEqual(owners.count, 1, "windows paying \(day)", file: file, line: line)
      XCTAssertEqual(owners.first, schedule.window(containing: day), day, file: file, line: line)
      day = PayPeriodCalendar.adding(days: 1, to: day) ?? "9999-12-31"
    }
  }

  internal func testCalendarMonthPaysEarlierMonthsOnTheOldPayday() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 20,
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)])

    XCTAssertEqual(schedule.payoutDate(for: "2026-09-30"), "2026-10-10")
    XCTAssertEqual(schedule.payoutDate(for: "2026-10-01"), "2026-11-20")
    XCTAssertEqual(paid(schedule, 2_026, 10), ["2026-09-01..2026-09-30 -> 2026-10-10"])
    XCTAssertEqual(paid(schedule, 2_026, 11), ["2026-10-01..2026-10-31 -> 2026-11-20"])
    assertEveryDayPaidOnce(schedule)
  }

  internal func testPaydayBeforeThePeriodEndsLeavesAMonthWithoutPayout() {
    let schedule = PayoutSchedule(
      periods: .always(Self.sixteenth), payrollDay: 10,
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-09-15", payrollDay: 25)])

    XCTAssertEqual(paid(schedule, 2_026, 9), ["2026-08-16..2026-09-15 -> 2026-09-25"])
    XCTAssertEqual(paid(schedule, 2_026, 10), [])
    XCTAssertEqual(paid(schedule, 2_026, 11), ["2026-09-16..2026-10-15 -> 2026-11-10"])
    XCTAssertEqual(paid(schedule, 2_026, 12), ["2026-10-16..2026-11-15 -> 2026-12-10"])
    assertEveryDayPaidOnce(schedule)
  }

  internal func testPaydayAfterThePeriodEndsPaysTwoWindowsInOneMonth() throws {
    let schedule = PayoutSchedule(
      periods: .always(Self.sixteenth), payrollDay: 25,
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-09-15", payrollDay: 10)])

    XCTAssertEqual(paid(schedule, 2_026, 9), ["2026-07-16..2026-08-15 -> 2026-09-10"])
    XCTAssertEqual(
      paid(schedule, 2_026, 10),
      ["2026-08-16..2026-09-15 -> 2026-10-10", "2026-09-16..2026-10-15 -> 2026-10-25"])
    XCTAssertEqual(paid(schedule, 2_026, 11), ["2026-10-16..2026-11-15 -> 2026-11-25"])
    assertEveryDayPaidOnce(schedule)

    let october = try XCTUnwrap(schedule.window(containing: "2026-10-01"))
    XCTAssertEqual(schedule.previousWindow(before: october)?.payoutDate, "2026-10-10")
  }

  internal func testFutureDatedChangeKeepsTheOldPaydayUntilThen() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 5,
      paydayHistory: [PaydayChange(lastWindowEnd: "2027-01-31", payrollDay: 20)])

    XCTAssertEqual(schedule.payoutDate(for: "2026-12-15"), "2027-01-20")
    XCTAssertEqual(schedule.payoutDate(for: "2027-01-31"), "2027-02-20")
    XCTAssertEqual(schedule.payoutDate(for: "2027-02-01"), "2027-03-05")
  }

  internal func testSeveralChangesEachPayTheirOwnWindows() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 25,
      paydayHistory: [
        PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 5),
        PaydayChange(lastWindowEnd: "2026-10-31", payrollDay: 15),
      ])

    XCTAssertEqual(
      ["2026-08-10", "2026-09-10", "2026-10-10", "2026-11-10"].map(schedule.payoutDate(for:)),
      ["2026-09-05", "2026-10-15", "2026-11-15", "2026-12-25"])
  }

  internal func testJobHistoryDecodesAndInvalidHistoryIsIgnored() throws {
    func decode(_ history: String) throws -> Job {
      let json =
        #"{"id":"job","user_id":"user-1","name":"Job","currency":"kr","is_default":true,"#
        + #""sort_order":0,"payroll_day":20,"payday_history":"# + history + "}"
      return try JSONDecoder().decode(Job.self, from: Data(json.utf8))
    }

    XCTAssertEqual(
      try decode(#"[{"until":"2026-09-30","payroll_day":10}]"#).payday_history,
      [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)])
    XCTAssertEqual(
      try decode(
        #"[{"until":"2026-10-31","payroll_day":10},{"until":"2026-09-30","payroll_day":12}]"#
      )
      .payday_history, [])
    XCTAssertEqual(try decode(#"[{"until":"2026-02-30","payroll_day":10}]"#).payday_history, [])
    XCTAssertEqual(try decode(#"[{"until":"2026-09-30","payroll_day":40}]"#).payday_history, [])
    XCTAssertEqual(try decode(#""oops""#).payday_history, [])
  }

  internal func testEngineUsesThePaydayOfTheShiftsPayWindow() throws {
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 20,
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-09-30", payrollDay: 10)])
    let snapshot = TestFixtures.wageSnapshot(jobId: "job")
    let shifts = [
      TestFixtures.shift(
        id: "old", shiftDate: "2026-09-30", startTime: "08:00", endTime: "16:00", jobId: "job"),
      TestFixtures.shift(
        id: "new", shiftDate: "2026-10-01", startTime: "08:00", endTime: "16:00", jobId: "job"),
    ]
    func payout(_ month: Int, _ id: String) -> String? {
      PayrollEngine.computeShiftsForMonth(
        .init(
          year: 2_026, month: month, shifts: shifts, recurring: [], snapshots: [snapshot],
          settings: nil, jobs: [job])
      ).first { $0.id == id }?.calculationContext?.scheduledPayoutDate
    }

    XCTAssertEqual(payout(9, "old"), "2026-10-10")
    XCTAssertEqual(payout(10, "new"), "2026-11-20")
  }

  private static let calendarTimeline = PaydayTimeline(
    payrollDay: 20,
    history: [
      PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5),
      PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 10),
    ])

  internal func testChangingPaydayBeforeBetweenAndAfterRecordedChanges() {
    let timeline = Self.calendarTimeline

    XCTAssertEqual(
      timeline.changingPayday(
        to: 25, fromFirstWindowOnOrAfter: "2027-01-01", periods: .always(.calendarMonth)),
      PaydayTimeline(
        payrollDay: 25,
        history: timeline.history + [PaydayChange(lastWindowEnd: "2026-12-31", payrollDay: 20)]))
    XCTAssertEqual(
      timeline.changingPayday(
        to: 25, fromFirstWindowOnOrAfter: "2026-06-01", periods: .always(.calendarMonth)),
      PaydayTimeline(
        payrollDay: 25,
        history: [
          PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5),
          PaydayChange(lastWindowEnd: "2026-05-31", payrollDay: 10),
        ]))
    XCTAssertEqual(
      timeline.changingPayday(
        to: 25, fromFirstWindowOnOrAfter: "2026-01-01", periods: .always(.calendarMonth)),
      PaydayTimeline(
        payrollDay: 25, history: [PaydayChange(lastWindowEnd: "2025-12-31", payrollDay: 5)]))
  }

  internal func testChangingToTheSamePaydayChangesNothing() {
    let timeline = Self.calendarTimeline

    XCTAssertEqual(
      timeline.changingPayday(
        to: 20, fromFirstWindowOnOrAfter: "2026-09-01", periods: .always(.calendarMonth)),
      timeline)
    XCTAssertEqual(
      timeline.changingPayday(
        to: 10, fromFirstWindowOnOrAfter: "2026-06-01", periods: .always(.calendarMonth)
      )
      .changingPayday(
        to: 20, fromFirstWindowOnOrAfter: "2026-09-01", periods: .always(.calendarMonth)),
      timeline)
    XCTAssertEqual(
      PaydayTimeline(payrollDay: 15, history: [])
        .changingPayday(
          to: 15, fromFirstWindowOnOrAfter: "2026-09-16", periods: .always(Self.sixteenth)),
      PaydayTimeline(payrollDay: 15, history: []))
  }

  internal func testChangingPaydayFromInsideAWindowStartsAtTheNextWindow() {
    let changed = PaydayTimeline(payrollDay: 25, history: [])
      .changingPayday(
        to: 10, fromFirstWindowOnOrAfter: "2026-09-20", periods: .always(Self.sixteenth))

    XCTAssertEqual(
      changed,
      PaydayTimeline(
        payrollDay: 10, history: [PaydayChange(lastWindowEnd: "2026-10-15", payrollDay: 25)]))
    let schedule = PayoutSchedule(
      periods: .always(Self.sixteenth), payrollDay: changed.payrollDay,
      paydayHistory: changed.history)
    XCTAssertEqual(schedule.payoutDate(for: "2026-10-15"), "2026-10-25")
    XCTAssertEqual(schedule.payoutDate(for: "2026-10-16"), "2026-12-10")
  }

  internal func testRemovingAChangeGivesItsWindowsTheEarlierPayday() {
    let timeline = Self.calendarTimeline

    XCTAssertEqual(
      timeline.removingChange(endingAt: "2026-08-31"),
      PaydayTimeline(
        payrollDay: 10, history: [PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5)]))
    XCTAssertEqual(
      timeline.removingChange(endingAt: "2026-03-31"),
      PaydayTimeline(
        payrollDay: 20, history: [PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 5)]))
    XCTAssertEqual(timeline.removingChange(endingAt: "2026-05-31"), timeline)
    XCTAssertEqual(
      timeline.changingPayday(
        to: 25, fromFirstWindowOnOrAfter: "2027-01-01", periods: .always(.calendarMonth)
      )
      .removingChange(endingAt: "2026-12-31"),
      timeline)
  }

  internal func testFixingAPaydayRewritesOnlyThatStretch() {
    let timeline = Self.calendarTimeline

    XCTAssertEqual(
      timeline.correctingPayday(to: 12, forWindowEnding: "2026-05-31"),
      PaydayTimeline(
        payrollDay: 20,
        history: [
          PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5),
          PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 12),
        ]))
    XCTAssertEqual(
      timeline.correctingPayday(to: 1, forWindowEnding: "2025-01-31"),
      PaydayTimeline(
        payrollDay: 20,
        history: [
          PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 1),
          PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 10),
        ]))
    XCTAssertEqual(
      timeline.correctingPayday(to: 25, forWindowEnding: "2027-02-28"),
      PaydayTimeline(payrollDay: 25, history: timeline.history))
  }

  internal func testFixingAPaydayToItsNeighboursJoinsTheStretches() {
    let timeline = Self.calendarTimeline

    XCTAssertEqual(
      timeline.correctingPayday(to: 20, forWindowEnding: "2026-06-30"),
      PaydayTimeline(
        payrollDay: 20, history: [PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5)]))
    let joined = timeline.correctingPayday(to: 5, forWindowEnding: "2026-04-30")
    XCTAssertEqual(
      joined,
      PaydayTimeline(
        payrollDay: 20, history: [PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 5)]))
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: joined.payrollDay, paydayHistory: joined.history
    )
    XCTAssertEqual(schedule.payoutDate(for: "2026-02-10"), "2026-03-05")
    XCTAssertEqual(schedule.payoutDate(for: "2026-08-10"), "2026-09-05")
    XCTAssertEqual(schedule.payoutDate(for: "2026-09-10"), "2026-10-20")
    XCTAssertEqual(timeline.correctingPayday(to: 10, forWindowEnding: "2026-07-31"), timeline)
  }

  internal func testPaydayChangeStartsWithTheFirstPeriodNotYetPaid() {
    let timeline = PaydayTimeline(payrollDay: 15, history: [])
    let onPayday = PaydayChangeDraft(
      current: timeline, periods: .always(.calendarMonth), today: "2026-12-15")

    XCTAssertEqual(onPayday.windowStart, "2026-11-01")
    XCTAssertEqual(onPayday.newDay, 15)
    XCTAssertFalse(onPayday.hasChanges)
    XCTAssertEqual(
      PaydayChangeDraft(current: timeline, periods: .always(.calendarMonth), today: "2026-12-16")
        .windowStart,
      "2026-12-01")
  }

  internal func testPaydayChangeSkipsAPeriodPaidEarlyBeforeAWeekendPayday() {
    let timeline = PaydayTimeline(payrollDay: 15, history: [])

    XCTAssertEqual(
      PaydayChangeDraft(current: timeline, periods: .always(.calendarMonth), today: "2026-11-14")
        .windowStart,
      "2026-11-01",
      "Sunday 15 November is paid on Friday the 13th, so October's pay is already out")
  }

  internal func testTaxChangeStartsTodayAfterAPlainPayout() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 20, paydayHistory: [])

    let start = schedule.taxChangeStart(today: "2026-11-25")

    XCTAssertEqual(start, "2026-11-25", "Friday 20 November is paid")
    XCTAssertEqual(schedule.firstWindow(paidOnOrAfter: start)?.payoutDate, "2026-12-20")
  }

  internal func testTaxChangeSkipsAPayoutPaidEarlyBeforeAWeekendPayday() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 15, paydayHistory: [])

    let start = schedule.taxChangeStart(today: "2026-11-14")

    XCTAssertEqual(
      start, "2026-11-16", "Sunday 15 November is paid on Friday the 13th, before today")
    XCTAssertEqual(schedule.firstWindow(paidOnOrAfter: start)?.payoutDate, "2026-12-15")
  }

  internal func testTaxChangeSkipsTheCurrentPeriodWhenItIsPaidEarly() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 1, paydayHistory: [])

    let start = schedule.taxChangeStart(today: "2026-10-31")

    XCTAssertEqual(start, "2026-11-02", "October's Sunday 1 November payday is paid on the 30th")
    XCTAssertEqual(schedule.firstWindow(paidOnOrAfter: start)?.payoutDate, "2026-12-01")
  }

  internal func testPaydayChangeToTheSameDayKeepsLaterChanges() {
    var draft = PaydayChangeDraft(
      current: Self.calendarTimeline, periods: .always(.calendarMonth), today: "2026-05-10")
    draft.windowStart = "2026-05-01"

    XCTAssertEqual(draft.newDay, 10)
    XCTAssertFalse(draft.hasChanges)
    draft.newDay = 12
    XCTAssertEqual(draft.replacedChanges.map(\.lastWindowEnd), ["2026-08-31"])
    XCTAssertEqual(
      draft.result,
      PaydayTimeline(
        payrollDay: 12,
        history: [
          PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5),
          PaydayChange(lastWindowEnd: "2026-04-30", payrollDay: 10),
        ]))
    draft.mode = .fix
    XCTAssertEqual(draft.replacedChanges, [])
    XCTAssertEqual(
      draft.result,
      PaydayTimeline(
        payrollDay: 20,
        history: [
          PaydayChange(lastWindowEnd: "2026-03-31", payrollDay: 5),
          PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 12),
        ]))
  }

  internal func testPaydayChangePreviewsAMonthWithTwoPayoutsOrNone() {
    var earlier = PaydayChangeDraft(
      current: PaydayTimeline(payrollDay: 25, history: []), periods: .always(Self.sixteenth),
      today: "2026-09-20")
    earlier.windowStart = "2026-10-16"
    earlier.newDay = 10

    XCTAssertEqual(earlier.payoutGaps.map(\.kind), [.noPayout])
    XCTAssertEqual(earlier.payoutGaps.map(\.month), ["2026-11-01"])
    XCTAssertEqual(earlier.payoutGaps.first?.lastBefore.payoutDate, "2026-10-25")
    XCTAssertEqual(earlier.payoutGaps.first?.firstAfter.payoutDate, "2026-12-10")

    var later = PaydayChangeDraft(
      current: PaydayTimeline(payrollDay: 10, history: []), periods: .always(Self.sixteenth),
      today: "2026-09-20")
    later.windowStart = "2026-10-16"
    later.newDay = 25

    XCTAssertEqual(later.payoutGaps.map(\.kind), [.twoPayouts])
    XCTAssertEqual(later.payoutGaps.map(\.month), ["2026-11-01"])

    var calendar = PaydayChangeDraft(
      current: PaydayTimeline(payrollDay: 25, history: []), periods: .always(.calendarMonth),
      today: "2026-09-20")
    calendar.newDay = 10
    XCTAssertEqual(calendar.payoutGaps, [])
  }

  internal func testChangesListEachPaydayMove() {
    XCTAssertEqual(
      Self.calendarTimeline.changes(periods: .always(.calendarMonth)),
      [
        PaydayTimeline.Change(
          lastWindowEnd: "2026-03-31", firstWindowStart: "2026-04-01", oldDay: 5, newDay: 10),
        PaydayTimeline.Change(
          lastWindowEnd: "2026-08-31", firstWindowStart: "2026-09-01", oldDay: 10, newDay: 20),
      ])
    XCTAssertEqual(
      PaydayTimeline(payrollDay: 20, history: []).changes(periods: .always(.calendarMonth)), [])
  }

  internal func testAPaydayWrittenEqualToTheLastEntryIsNotAChange() throws {
    // An old build or the assistant saved the 15th again over a history ending on the 15th.
    let timeline = PaydayTimeline(
      payrollDay: 15,
      history: [
        PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 10),
        PaydayChange(lastWindowEnd: "2026-10-31", payrollDay: 15),
      ])

    XCTAssertEqual(
      timeline.changes(periods: .always(.calendarMonth)),
      [
        PaydayTimeline.Change(
          lastWindowEnd: "2026-08-31", firstWindowStart: "2026-09-01", oldDay: 10, newDay: 15)
      ])
    XCTAssertEqual(
      timeline.removing(try XCTUnwrap(timeline.changes(periods: .always(.calendarMonth)).first)),
      PaydayTimeline(payrollDay: 10, history: []))
  }

  internal func testChangesRecordedInCalendarMonthsStartWithTheCurrentPeriodsWindows() throws {
    let changes = Self.calendarTimeline.changes(periods: .always(Self.sixteenth))

    XCTAssertEqual(changes.map(\.firstWindowStart), ["2026-03-16", "2026-08-16"])
    XCTAssertEqual(changes.map(\.lastWindowEnd), ["2026-03-31", "2026-08-31"])
    let first = try XCTUnwrap(changes.first)
    XCTAssertEqual(
      Self.calendarTimeline.lastDay(of: first, periods: .always(Self.sixteenth)), "2026-08-15")
    XCTAssertEqual(
      Self.calendarTimeline.removing(first),
      PaydayTimeline(
        payrollDay: 20, history: [PaydayChange(lastWindowEnd: "2026-08-31", payrollDay: 5)]))
  }

  // MARK: - Two-weekly

  internal func testBiweeklyWindowsFollowTheAnchor() {
    let schedule = PayoutSchedule(
      periods: .always(.biweekly(anchorEnd: "2026-09-13", payoutDelayDays: 5)), payrollDay: 1,
      paydayHistory: [])

    XCTAssertEqual(
      schedule.window(containing: "2026-09-13"),
      PayWindow(start: "2026-08-31", end: "2026-09-13", payoutDate: "2026-09-18"))
    XCTAssertEqual(
      schedule.window(containing: "2026-09-14"),
      PayWindow(start: "2026-09-14", end: "2026-09-27", payoutDate: "2026-10-02"))
    XCTAssertEqual(
      schedule.window(containing: "2026-08-30"),
      PayWindow(start: "2026-08-17", end: "2026-08-30", payoutDate: "2026-09-04"))
  }

  internal func testBiweeklyCanPayTwoOrThreeTimesAMonth() {
    let schedule = PayoutSchedule(
      periods: .always(.biweekly(anchorEnd: "2026-09-13", payoutDelayDays: 5)), payrollDay: 1,
      paydayHistory: [])

    XCTAssertEqual(
      schedule.windows(paidInYear: 2_026, month: 9).map(\.payoutDate),
      ["2026-09-04", "2026-09-18"])
    XCTAssertEqual(
      schedule.windows(paidInYear: 2_026, month: 10).map(\.payoutDate),
      ["2026-10-02", "2026-10-16", "2026-10-30"])
  }

  internal func testPreviousWindowIsTheOneBefore() throws {
    let biweekly = PayoutSchedule(
      periods: .always(.biweekly(anchorEnd: "2026-09-13", payoutDelayDays: 5)), payrollDay: 1,
      paydayHistory: [])
    let window = try XCTUnwrap(biweekly.window(containing: "2026-09-20"))
    XCTAssertEqual(biweekly.previousWindow(before: window)?.payoutDate, "2026-09-18")

    let monthly = PayoutSchedule(
      periods: .always(.monthly(startDay: 16, payoutMonthOffset: 0)), payrollDay: 25,
      paydayHistory: [])
    let januaryWindow = try XCTUnwrap(monthly.window(containing: "2027-01-10"))
    XCTAssertEqual(monthly.previousWindow(before: januaryWindow)?.payoutDate, "2026-12-25")
  }

  // MARK: - Storage

  internal func testStorageRoundTripAndFallback() throws {
    XCTAssertNil(PayPeriod.calendarMonth.storageJSON)

    let biweekly = PayPeriod.biweekly(anchorEnd: "2026-09-13", payoutDelayDays: 5)
    XCTAssertEqual(PayPeriod.fromStorageJSON(biweekly.storageJSON), biweekly)

    let monthly = PayPeriod.monthly(startDay: 16, payoutMonthOffset: 0)
    let json = try XCTUnwrap(monthly.storageJSON)
    XCTAssertTrue(json.contains(#""type":"monthly""#))
    XCTAssertEqual(PayPeriod.fromStorageJSON(json), monthly)

    XCTAssertEqual(PayPeriod.fromStorageJSON(nil), .calendarMonth)
    XCTAssertEqual(
      PayPeriod.fromStorageJSON(#"{"type":"monthly","startDay":31,"payoutMonthOffset":0}"#),
      .calendarMonth)
  }

  internal func testJobDecodingIgnoresInvalidPayPeriod() throws {
    let json = #"""
      {"id":"job","user_id":"user-1","name":"Job","currency":"kr","is_default":true,
       "sort_order":0,"pay_period":{"type":"weekly"}}
      """#
    let job = try JSONDecoder().decode(Job.self, from: Data(json.utf8))
    XCTAssertNil(job.pay_period)
  }

  // MARK: - Engine

  internal func testEngineUsesTheJobPayPeriodForPayoutDateAndHalfTax() throws {
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 25, halfTaxMonth: 12,
      payPeriod: .monthly(startDay: 16, payoutMonthOffset: 0))
    let snapshot = TestFixtures.wageSnapshot(
      taxEnabled: true, taxPercentage: 30, breakEnabled: false, jobId: "job")
    let shifts = [
      TestFixtures.shift(
        id: "before", shiftDate: "2026-12-10", startTime: "08:00", endTime: "16:00", jobId: "job"),
      TestFixtures.shift(
        id: "after", shiftDate: "2026-12-20", startTime: "08:00", endTime: "16:00", jobId: "job"),
    ]

    let result = PayrollEngine.computeShiftsForMonth(
      .init(
        year: 2_026, month: 12, shifts: shifts, recurring: [], snapshots: [snapshot],
        settings: nil, jobs: [job]))
    let before = try XCTUnwrap(result.first { $0.id == "before" })
    let after = try XCTUnwrap(result.first { $0.id == "after" })

    // 10 Dec is in 16 Nov-15 Dec, paid 25 Dec with half tax.
    XCTAssertEqual(before.calculationContext?.scheduledPayoutDate, "2026-12-25")
    XCTAssertEqual(before.calculationContext?.halfTaxApplied, true)
    // 20 Dec is in 16 Dec-15 Jan, paid 25 Jan with full tax.
    XCTAssertEqual(after.calculationContext?.scheduledPayoutDate, "2027-01-25")
    XCTAssertEqual(after.calculationContext?.halfTaxApplied, false)
  }

  // MARK: - Dashboard

  internal func testDashboardNextPayoutIncludesShiftsFromBothSidesOfMonthBoundary() throws {
    let periods: [PayPeriod] = [
      .monthly(startDay: 16, payoutMonthOffset: 0),
      .biweekly(anchorEnd: "2026-10-04", payoutDelayDays: 5),
    ]
    let now = try XCTUnwrap(Date.fromISODateString("2026-09-28"))
    let settings = try JSONDecoder().decode(
      UserSettings.self, from: Data(#"{"user_id":"user-1","theme":"system"}"#.utf8))
    for period in periods {
      let job = TestFixtures.job(id: "job", isDefault: true, payrollDay: 25, payPeriod: period)
      let september = TestFixtures.computedShift(
        id: "september", shiftDate: "2026-09-28", startTime: "08:00", endTime: "09:00",
        jobId: job.id, gross: 200)
      let october = TestFixtures.computedShift(
        id: "october", shiftDate: "2026-10-01", startTime: "08:00", endTime: "10:00",
        jobId: job.id, gross: 400)
      let outside = TestFixtures.computedShift(
        id: "outside", shiftDate: "2026-10-31", startTime: "08:00", endTime: "09:00",
        jobId: job.id, gross: 999)
      let cards = DashboardViewModel.buildPayrollCardSnapshot(
        .init(
          displayedMonthShifts: [september], previousMonthShifts: [],
          laterMonthShifts: [[october, outside]], payrollAdjustmentsByPayoutMonth: [:],
          previousPayrollAdjustments: [], snapshots: [], settings: settings, jobs: [job],
          displayYM: (year: 2_026, month: 9), fallbackCurrency: "kr",
          fallbackPayrollDate: now, fallbackPreviousGross: 0, fallbackPreviousNet: nil,
          fallbackPreviousTax: nil, fallbackPreviousTaxEnabled: false,
          fallbackPreviousHasPayrollAdjustments: false, now: now))

      let first = try XCTUnwrap(cards.variants.first)
      XCTAssertEqual(first.gross, 600, accuracy: 0.001)
      XCTAssertEqual(first.jobBreakdowns.first?.earningsPeriodEnd?.yearMonth().month, 10)
    }
  }

  internal func testDashboardPayoutLeavesOutAShiftThatAnotherJobReplaces() throws {
    let jobs = [
      TestFixtures.job(id: "a", isDefault: true, payrollDay: 15),
      TestFixtures.job(id: "b", isDefault: false, payrollDay: 15),
    ]
    let cards = try payoutCards(
      jobs: jobs, now: "2027-01-05",
      shifts: [
        TestFixtures.computedShift(
          id: "kept", shiftDate: "2026-12-21", startTime: "09:00", endTime: "17:00", jobId: "a",
          gross: 1_600),
        TestFixtures.computedShift(
          id: "replaced", shiftDate: "2026-12-22", startTime: "09:00", endTime: "17:00",
          jobId: "a", gross: 1_600),
        TestFixtures.computedShift(
          id: "replacing", shiftDate: "2026-12-22", startTime: "12:00", endTime: "18:00",
          jobId: "b", gross: 1_200),
      ])

    XCTAssertEqual(try XCTUnwrap(cards.variants.first).gross, 2_800, accuracy: 0.001)
  }

  internal func testAPayoutNeverAddsJobsPaidInDifferentCurrencies() throws {
    let jobs = [
      TestFixtures.job(id: "kroner", isDefault: true, currency: "kr", payrollDay: 15),
      TestFixtures.job(id: "dollars", isDefault: false, currency: "$", payrollDay: 15),
    ]
    let cards = try payoutCards(
      jobs: jobs, now: "2027-01-05",
      shifts: [
        TestFixtures.computedShift(
          id: "kr", shiftDate: "2026-12-21", startTime: "09:00", endTime: "17:00",
          jobId: "kroner", gross: 10_000),
        TestFixtures.computedShift(
          id: "usd", shiftDate: "2026-12-22", startTime: "09:00", endTime: "17:00",
          jobId: "dollars", gross: 800),
      ])

    let payout = try XCTUnwrap(cards.variants.first)
    XCTAssertEqual(payout.currency, "kr")
    XCTAssertEqual(payout.gross, 10_000, accuracy: 0.001, "the card shows kroner only")
    XCTAssertEqual(
      Set(
        PayrollCurrencyTotal.byCurrency(payout.jobBreakdowns).map {
          "\(Int($0.payout)) \($0.currency)"
        }),
      ["10000 kr", "800 $"], "the details list one total per currency")
    XCTAssertEqual(
      payout.otherCurrencyTotals.map { "\(Int($0.payout)) \($0.currency)" }, ["800 $"],
      "the card names the dollars beside its amount")
  }

  internal func testAnAdjustmentInAnotherCurrencyStaysOutOfTheJobsPay() throws {
    // 1 000 kr of shifts and a correction of -$1 000 are not the same money, so the payout
    // neither drops to zero nor disappears.
    let job = TestFixtures.job(id: "job", isDefault: true, currency: "kr", payrollDay: 15)
    let cards = try payoutCards(
      jobs: [job], now: "2027-01-05",
      shifts: [
        TestFixtures.computedShift(
          id: "shift", shiftDate: "2026-12-21", startTime: "09:00", endTime: "17:00",
          jobId: "job", gross: 1_000)
      ],
      adjustments: [
        makeAdjustment(payoutDate: "2027-01-15", amount: -1_000, currency: "$"),
        makeAdjustment(payoutDate: "2027-01-15", amount: 200, currency: "kr"),
      ])

    let payout = try XCTUnwrap(cards.variants.first).splitByCurrency
    XCTAssertEqual(payout.currency, "kr")
    XCTAssertEqual(payout.gross, 1_200, accuracy: 0.001)
    XCTAssertEqual(
      payout.jobBreakdowns.map { "\(Int($0.gross)) \($0.currency)" }, ["1200 kr", "-1000 $"])
    XCTAssertEqual(payout.jobBreakdowns.map(\.jobId), ["job", "job"])
    XCTAssertEqual(payout.jobBreakdowns.map(\.isJobCurrency), [true, false])

    let onlyDollars = try payoutCards(
      jobs: [job], now: "2027-01-05", shifts: [],
      adjustments: [makeAdjustment(payoutDate: "2027-01-15", amount: 300, currency: "$")])
    XCTAssertEqual(
      onlyDollars.variants.first?.splitByCurrency.jobBreakdowns.map {
        "\(Int($0.gross)) \($0.currency)"
      },
      ["0 kr", "300 $"], "money in another currency keeps the payout on Home")
  }

  internal func testThePreviousMonthsFigureCountsOnlyTheCurrencyItIsShownIn() {
    let jobs = [
      TestFixtures.job(id: "kroner", isDefault: true, currency: "kr", payrollDay: 15),
      TestFixtures.job(id: "dollars", isDefault: false, currency: "$", payrollDay: 15),
    ]
    let home = DashboardViewModel.buildDashboardDataOffMain(
      .init(
        displayedMonthShifts: [], displayedMonthEvents: [],
        previousMonthShifts: [
          TestFixtures.computedShift(
            id: "kr", shiftDate: "2026-11-20", startTime: "09:00", endTime: "17:00",
            jobId: "kroner", gross: 10_000),
          TestFixtures.computedShift(
            id: "usd", shiftDate: "2026-11-21", startTime: "09:00", endTime: "17:00",
            jobId: "dollars", gross: 800),
        ],
        previousPayrollAdjustments: [
          makeAdjustment(payoutDate: "2026-12-15", amount: 500, currency: "kr"),
          makeAdjustment(payoutDate: "2026-12-15", amount: 70, currency: "$"),
        ],
        snapshots: [], settings: UserSettings.defaults(for: "user-1"),
        displayYM: (2_026, 12), previousYM: (2_026, 11), currency: "kr", jobs: jobs))

    XCTAssertEqual(home.currency, "kr")
    XCTAssertEqual(home.previousMonthGross, 10_500, accuracy: 0.001)
  }

  internal func testDashboardSkipsAPaydayWithNothingToPay() throws {
    // The new job's payday on the 25th comes first, but it has no shifts in November.
    let jobs = [
      TestFixtures.job(id: "old", isDefault: true, payrollDay: 15),
      TestFixtures.job(id: "new", isDefault: false, payrollDay: 25),
    ]
    let cards = try payoutCards(
      jobs: jobs, now: "2026-12-22",
      shifts: [
        TestFixtures.computedShift(
          id: "old", shiftDate: "2026-12-21", startTime: "09:00", endTime: "17:00", jobId: "old",
          gross: 1_600)
      ])

    let next = try XCTUnwrap(cards.variants.first)
    XCTAssertEqual(next.gross, 1_600, accuracy: 0.001)
    XCTAssertEqual(next.payoutDate.toISODateString(), "2027-01-15")
  }

  internal func testDashboardPaysEveryShiftOfAPayoutMonthsAhead() throws {
    // Paid on the 25th for the 16th to the 15th, so a payout spans two months.
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 25,
      payPeriod: .monthly(startDay: 16, payoutMonthOffset: 0))
    // 25 March 2027 is Maundy Thursday, so that payday moves to the day before.
    for (days, payday) in [
      (["2027-01-20", "2027-02-10"], "2027-02-25"), (["2027-02-20", "2027-03-10"], "2027-03-24"),
    ] {
      let cards = try payoutCards(
        jobs: [job], now: "2026-12-22",
        shifts: days.map {
          TestFixtures.computedShift(
            id: $0, shiftDate: $0, startTime: "09:00", endTime: "17:00", jobId: "job",
            gross: 1_600)
        })

      let next = try XCTUnwrap(cards.variants.first)
      XCTAssertEqual(next.gross, 3_200, accuracy: 0.001, payday)
      XCTAssertEqual(next.payoutDate.toISODateString(), payday)
    }
  }

  /// Home prices two months before a payout's month up to that month. A longer pay period would
  /// show only part of the payout.
  internal func testEveryPayPeriodFitsInTheMonthsHomeLoads() {
    var periods: [PayPeriod] = [0, 5, 14].map {
      .biweekly(anchorEnd: "2026-10-04", payoutDelayDays: $0)
    }
    for startDay in 1...28 {
      periods.append(.monthly(startDay: startDay, payoutMonthOffset: 0))
      periods.append(.monthly(startDay: startDay, payoutMonthOffset: 1))
    }
    let histories: [[PaydayChange]] = [
      [], [PaydayChange(lastWindowEnd: "2027-04-15", payrollDay: 25)],
      [PaydayChange(lastWindowEnd: "2027-04-15", payrollDay: 1)],
    ]
    let jobs: [Job] = periods.flatMap { period in
      histories.flatMap { history in
        [1, 10, 15, 25, 31].map { payrollDay in
          TestFixtures.job(
            id: "job", isDefault: true, payrollDay: payrollDay, payPeriod: period,
            paydayHistory: history)
        }
      }
    }
    var checked = 0
    for month in 1...12 {
      let previous = Date.previousYearMonth(from: (year: 2_027, month: month))
      let earliest = Date.previousYearMonth(from: previous)
      let firstDay: String = Date.firstDayOfMonth(year: earliest.year, month: earliest.month)
      let after = Date.nextYearMonth(from: (year: 2_027, month: month))
      let dayAfter: String = Date.firstDayOfMonth(year: after.year, month: after.month)
      for job in jobs {
        let schedule = PayoutSchedule(job: job, fallbackPayrollDay: 15)
        for window in schedule.windows(paidInYear: 2_027, month: month) {
          checked += 1
          XCTAssertGreaterThanOrEqual(window.start, firstDay)
          XCTAssertLessThan(window.end, dayAfter)
        }
      }
    }
    XCTAssertGreaterThan(checked, 9_000)
  }

  internal func testAMonthWithoutAPayoutTakesNoAdjustment() throws {
    // Moving the payday from the 25th to the 10th leaves October 2026 with nothing paid.
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 10, payPeriod: Self.sixteenth,
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-09-15", payrollDay: 25)])
    let now = try XCTUnwrap(Date.fromISODateString("2026-12-01"))
    func card(month: Int) throws -> PayrollCardVariant {
      let shift = TestFixtures.computedShift(
        id: "shift", shiftDate: "2026-09-01", startTime: "08:00", endTime: "16:00",
        jobId: job.id, gross: 1_600)
      let cards = DashboardViewModel.buildPayrollCardSnapshot(
        .init(
          displayedMonthShifts: month == 9 ? [shift] : [],
          previousMonthShifts: month == 9 ? [] : [shift],
          laterMonthShifts: [], payrollAdjustmentsByPayoutMonth: [:],
          previousPayrollAdjustments: [], snapshots: [],
          settings: UserSettings.defaults(for: "user-1"), jobs: [job],
          displayYM: (year: 2_026, month: month), fallbackCurrency: "kr",
          fallbackPayrollDate: now, fallbackPreviousGross: 0, fallbackPreviousNet: nil,
          fallbackPreviousTax: nil, fallbackPreviousTaxEnabled: false,
          fallbackPreviousHasPayrollAdjustments: false, now: now))
      return try XCTUnwrap(cards.variants.first)
    }

    XCTAssertFalse(try card(month: 10).acceptsAdjustments, "nothing is paid in October")
    XCTAssertTrue(try card(month: 9).acceptsAdjustments, "25 September pays the job")
  }

  /// Home's payout cards for the month `now` is in, from the months Home loads.
  private func payoutCards(
    jobs: [Job], now: String, shifts: [ShiftWithComputations],
    adjustments: [PayrollAdjustment] = []
  ) throws -> DashboardPayrollCardSnapshot {
    let now = try XCTUnwrap(Date.fromISODateString(now))
    let month = now.yearMonth()
    let previous = Date.previousYearMonth(from: month)
    func shiftsIn(_ month: (year: Int, month: Int)) -> [ShiftWithComputations] {
      shifts.filter {
        $0.shiftDate.hasPrefix(String(format: "%04d-%02d-", month.year, month.month))
      }
    }
    return DashboardViewModel.buildHomePayrollCards(
      .init(
        displayedMonthShifts: shiftsIn(month), previousMonthShifts: shiftsIn(previous),
        earlierMonthShifts: shiftsIn(Date.previousYearMonth(from: previous)),
        laterMonthShifts: DashboardPayrollSelector.laterMonths(after: month, now: now)
          .map(shiftsIn),
        payrollAdjustmentsByPayoutMonth: adjustments.isEmpty
          ? [:] : [PayrollReadMonth(year: month.year, month: month.month): adjustments],
        previousPayrollAdjustments: [], snapshots: [],
        settings: UserSettings.defaults(for: "user-1"), jobs: jobs, displayYM: month,
        fallbackCurrency: "kr",
        fallbackPayrollDate: now, fallbackPreviousGross: 0, fallbackPreviousNet: nil,
        fallbackPreviousTax: nil, fallbackPreviousTaxEnabled: false,
        fallbackPreviousHasPayrollAdjustments: false, now: now))
  }

  internal func testDashboardShowsEachTwoWeeklyPayoutSeparately() throws {
    let job = TestFixtures.job(
      id: "job", isDefault: true,
      payPeriod: .biweekly(anchorEnd: "2026-09-13", payoutDelayDays: 5))
    let now = try XCTUnwrap(Date.fromISODateString("2026-09-10"))

    let upcoming = DashboardPayrollSelector.selections(
      displayYM: (year: 2_026, month: 9), jobs: [job], fallbackPayrollDay: 25,
      isViewingCurrentMonth: true, now: now)
    XCTAssertEqual(upcoming.map { $0.payoutDate.toISODateString() }, ["2026-09-18"])
    XCTAssertEqual(
      upcoming.first?.windowsByJobId["job"],
      PayWindow(start: "2026-08-31", end: "2026-09-13", payoutDate: "2026-09-18"))

    let passed = DashboardPayrollSelector.previousPassedSelections(
      displayYM: (year: 2_026, month: 9), jobs: [job], fallbackPayrollDay: 25, now: now)
    XCTAssertEqual(passed.map { $0.payoutDate.toISODateString() }, ["2026-09-04"])

    let selection = try XCTUnwrap(upcoming.first)
    XCTAssertEqual(
      DashboardPayrollSelector.previousPayoutStartDate(
        for: selection, jobs: [job], fallbackPayrollDay: 25)?.toISODateString(),
      "2026-09-04")
  }

  internal func testDashboardKeepsBothPeriodsWhenAPaydayChangeMovesThemToOneDay() throws {
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 3,
      payPeriod: .monthly(startDay: 3, payoutMonthOffset: 0),
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-12-02", payrollDay: 2)])

    // 2 and 3 January 2027 are a weekend after New Year's Day, so both move to 31 December.
    let selections = DashboardPayrollSelector.selections(
      displayYM: (year: 2_027, month: 1), jobs: [job], fallbackPayrollDay: 25,
      isViewingCurrentMonth: false)

    XCTAssertEqual(selections.map { $0.payoutDate.toISODateString() }, ["2026-12-31"])
    XCTAssertEqual(selections.first?.jobIds, ["job"])
    XCTAssertEqual(
      selections.first?.windowsByJobId["job"],
      PayWindow(start: "2026-11-03", end: "2027-01-02", payoutDate: "2027-01-02"))
  }

  internal func testDashboardFindsTheNextPayoutPastAMonthWithNone() throws {
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 10,
      payPeriod: .monthly(startDay: 16, payoutMonthOffset: 0),
      paydayHistory: [PaydayChange(lastWindowEnd: "2026-09-15", payrollDay: 25)])
    let now = try XCTUnwrap(Date.fromISODateString("2026-09-26"))

    let next = DashboardPayrollSelector.select(
      displayYM: (year: 2_026, month: 9), jobs: [job], fallbackPayrollDay: 25,
      isViewingCurrentMonth: true, now: now)

    XCTAssertEqual(next?.payoutDate.toISODateString(), "2026-11-10")
    XCTAssertEqual(next?.payoutMonth, 11)
    XCTAssertEqual(
      next?.windowsByJobId["job"],
      PayWindow(start: "2026-09-16", end: "2026-10-15", payoutDate: "2026-11-10"))
  }

  internal func testDashboardSkipsANextMonthPayoutAlreadyPaidEarly() throws {
    let job = TestFixtures.job(
      id: "job", isDefault: true, payrollDay: 1, payPeriod: nil, paydayHistory: [])
    let now = try XCTUnwrap(Date.fromISODateString("2026-10-31"))

    let next = DashboardPayrollSelector.select(
      displayYM: (year: 2_026, month: 10), jobs: [job], fallbackPayrollDay: 1,
      isViewingCurrentMonth: true, now: now)

    XCTAssertEqual(
      next?.payoutDate.toISODateString(), "2026-12-01",
      "Sunday 1 November is paid on Friday 30 October")
  }

  internal func testAdjustmentGoesToOnePayoutWhenAMonthHasSeveral() throws {
    let paydays = try ["2026-10-02", "2026-10-16", "2026-10-30"].map {
      try XCTUnwrap(Date.fromISODateString($0))
    }
    func owner(of date: String) -> [String] {
      let adjustment = makeAdjustment(payoutDate: date)
      return paydays.filter {
        DashboardPayrollAdjustmentFilter.matches(
          adjustment, payoutDate: $0, jobPayoutDatesInMonth: paydays)
      }.map { $0.toISODateString() }
    }

    XCTAssertEqual(owner(of: "2026-10-01"), ["2026-10-02"])
    XCTAssertEqual(owner(of: "2026-10-16"), ["2026-10-16"])
    XCTAssertEqual(owner(of: "2026-10-31"), ["2026-10-30"])
    XCTAssertEqual(owner(of: "2026-11-02"), [])
  }

  private func makeAdjustment(
    payoutDate: String, amount: Double = 500, currency: String = "kr"
  ) -> PayrollAdjustment {
    PayrollAdjustment(
      id: "adjustment-\(amount)-\(currency)",
      user_id: "user-1",
      job_id: "job",
      amount: amount,
      currency: currency,
      category: .bonus,
      tax_treatment: .grossTaxable,
      description: "Bonus",
      note: nil,
      curated_note: nil,
      curated_description: nil,
      curated_link: nil,
      curated_link_title: nil,
      earned_from_date: nil,
      earned_to_date: nil,
      payout_date: payoutDate,
      created_at: nil,
      updated_at: nil,
      revision: nil,
      deleted_at: nil
    )
  }

  deinit {
    // Required by SwiftLint for XCTestCase subclasses.
  }
}
