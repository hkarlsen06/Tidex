import XCTest

@testable import Tidex

internal final class ClockSessionRulesTests: XCTestCase {

  internal func testNightSessionSurvivesMidnightUntilMaxDuration() {
    let startedAt: Date = Date.fromDateAndTime("2026-03-02", time: "22:00") ?? Date()
    let session: TemporaryClockSession = TemporaryClockSession(
      id: "clock-1",
      userId: "user-1",
      jobId: nil,
      startedAt: startedAt,
      createdAt: startedAt
    )

    let afterMidnight: Date = Date.fromDateAndTime("2026-03-03", time: "03:00") ?? Date()
    let justBeforeLimit: Date = Date.fromDateAndTime("2026-03-03", time: "21:59") ?? Date()
    let atLimit: Date = Date.fromDateAndTime("2026-03-03", time: "22:00") ?? Date()

    XCTAssertEqual(ClockSessionRules.hasExceededMaxDuration(session, at: afterMidnight), false)
    XCTAssertEqual(ClockSessionRules.hasExceededMaxDuration(session, at: justBeforeLimit), false)
    XCTAssertEqual(ClockSessionRules.hasExceededMaxDuration(session, at: atLimit), true)
  }

  internal func testIsShiftOngoingHandlesCrossMidnightShift() {
    let shift: ShiftRow = TestFixtures.shift(
      shiftDate: "2026-03-02",
      startTime: "22:00",
      endTime: "06:00"
    )

    let beforeMidnight: Date = Date.fromDateAndTime("2026-03-02", time: "23:30") ?? Date()
    let afterMidnight: Date = Date.fromDateAndTime("2026-03-03", time: "01:00") ?? Date()
    let ended: Date = Date.fromDateAndTime("2026-03-03", time: "06:00") ?? Date()

    XCTAssertEqual(ClockSessionRules.isShiftOngoing(shift, at: beforeMidnight), true)
    XCTAssertEqual(ClockSessionRules.isShiftOngoing(shift, at: afterMidnight), true)
    XCTAssertEqual(ClockSessionRules.isShiftOngoing(shift, at: ended), false)
  }

  internal func testExtendingANightShiftCrossesMidnightButStaysUnder24Hours() throws {
    let shift: ShiftRow = TestFixtures.shift(
      shiftDate: "2026-03-02", startTime: "22:00", endTime: "06:00")

    let extended: Date = try XCTUnwrap(ClockSessionRules.extendedEnd(of: shift, byMinutes: 90))

    XCTAssertEqual(extended, Date.fromDateAndTime("2026-03-03", time: "07:30"))
    XCTAssertNotNil(ClockSessionRules.extendedEnd(of: shift, byMinutes: 16 * 60 - 1))
    XCTAssertNil(
      ClockSessionRules.extendedEnd(of: shift, byMinutes: 16 * 60), "24 hours fits no HH:mm")
  }

  @MainActor
  internal func testClockSessionEarnsFromItsStartMinuteToNow() throws {
    let startedAt: Date = try XCTUnwrap(Date.fromDateAndTime("2026-03-02", time: "09:00"))
    let session: TemporaryClockSession = TemporaryClockSession(
      id: "clock-1", userId: "user-1", jobId: nil, startedAt: startedAt.addingTimeInterval(30),
      createdAt: startedAt)
    let snapshot: WageSnapshot = TestFixtures.wageSnapshot(hourlyWage: 200)

    let twoHoursIn: ShiftWithComputations = ClockSessionRules.shiftSoFar(
      session, snapshots: [snapshot], job: nil, settings: nil,
      at: startedAt.addingTimeInterval(2 * 3_600 + 45))
    let firstMinute: ShiftWithComputations = ClockSessionRules.shiftSoFar(
      session, snapshots: [snapshot], job: nil, settings: nil,
      at: startedAt.addingTimeInterval(50))

    XCTAssertEqual(twoHoursIn.grossPay, 400, accuracy: 0.001)
    XCTAssertEqual(firstMinute.grossPay, 0, "a zero-length session must not read as 24 hours")
  }

  /// `soFar.test.ts` in the web app checks the same three cases.
  @MainActor
  internal func testClockSessionTaxIsItsPayoutDates() throws {
    let snapshots: [WageSnapshot] = [
      TestFixtures.wageSnapshot(
        taxEnabled: true, taxPercentage: 30, breakEnabled: false, jobId: "job"),
      TestFixtures.wageSnapshot(
        fromDate: "2027-01-01", taxEnabled: true, taxPercentage: 40, breakEnabled: false,
        jobId: "job"),
    ]
    // Paid on the 25th of the next month. November's work is paid in December's half-tax month,
    // and December's work in January, with that month's tax and no halving.
    for (date, net) in [("2026-10-20", 280.0), ("2026-11-20", 340.0), ("2026-12-20", 240.0)] {
      let start: Date = try XCTUnwrap(Date.fromDateAndTime(date, time: "09:00"))
      let soFar: ShiftWithComputations = ClockSessionRules.shiftSoFar(
        TemporaryClockSession(
          id: "clock-1", userId: "user-1", jobId: "job", startedAt: start, createdAt: start),
        snapshots: snapshots,
        job: TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: 12),
        settings: nil, at: start.addingTimeInterval(2 * 3_600))
      XCTAssertEqual(soFar.grossPay, 400, accuracy: 0.001, date)
      XCTAssertEqual(soFar.netPay, net, accuracy: 0.001, date)
    }
  }

  @MainActor
  internal func testARunningShiftKeepsItsManualBreak() throws {
    let now: Date = try XCTUnwrap(Date.fromDateAndTime("2026-03-02", time: "16:00"))
    let snapshot: WageSnapshot = TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false)
    let row: ShiftRow = TestFixtures.shift(
      shiftDate: "2026-03-02", startTime: "08:00", endTime: "18:00",
      customPauseWindows: CustomPauseWindows(windows: [PauseWindow(start: "11:00", end: "12:00")]))
    let shift: ShiftWithComputations = ShiftWithComputations(
      shift: row, computed: PayrollCalculator.computeShift(row, snapshot: snapshot),
      taxEnabled: false, taxPercentage: 0)

    let soFar: ShiftWithComputations = ClockSessionRules.shiftSoFar(
      shift, snapshot: snapshot, at: now)

    XCTAssertEqual(soFar.grossPay, 1_400, accuracy: 0.001)
  }

  internal func testEditedClockOutTimesStayOnTheNightTheShiftWasWorked() throws {
    func at(_ date: String, _ time: String) throws -> Date {
      try XCTUnwrap(Date.fromDateAndTime(date, time: time))
    }
    let session: DateInterval = DateInterval(
      start: try at("2026-03-10", "22:00"), end: try at("2026-03-11", "06:10"))
    // The time fields put every edited time on the day the sheet is open.
    let earlierStart: DateInterval? = ClockSessionRules.reviewRange(
      start: try at("2026-03-11", "21:45"), end: session.end, original: session)
    let startAfterMidnight: DateInterval? = ClockSessionRules.reviewRange(
      start: try at("2026-03-11", "00:15"), end: session.end, original: session)
    let endBeforeMidnight: DateInterval? = ClockSessionRules.reviewRange(
      start: session.start, end: try at("2026-03-11", "23:30"), original: session)
    let both: DateInterval? = ClockSessionRules.reviewRange(
      start: try at("2026-03-11", "21:45"), end: try at("2026-03-11", "06:00"), original: session)

    XCTAssertEqual(
      earlierStart, DateInterval(start: try at("2026-03-10", "21:45"), end: session.end))
    XCTAssertEqual(
      startAfterMidnight, DateInterval(start: try at("2026-03-11", "00:15"), end: session.end))
    XCTAssertEqual(
      endBeforeMidnight, DateInterval(start: session.start, end: try at("2026-03-10", "23:30")))
    XCTAssertEqual(
      both,
      DateInterval(start: try at("2026-03-10", "21:45"), end: try at("2026-03-11", "06:00")))
  }

  internal func testCorrectingBothClockedTimesKeepsTheShiftOnTheNightItWasWorked() throws {
    func at(_ day: Int, _ time: String) throws -> Date {
      try XCTUnwrap(Date.fromDateAndTime("2026-03-\(day)", time: time))
    }
    func review(
      _ original: (Date, Date), start: String, end: String
    ) throws -> DateInterval? {
      // The time fields put every edited time on the day the sheet is open.
      ClockSessionRules.reviewRange(
        start: try at(11, start), end: try at(11, end),
        original: DateInterval(start: original.0, end: original.1))
    }

    XCTAssertEqual(
      try review((at(10, "23:50"), at(11, "08:30")), start: "00:10", end: "08:00"),
      DateInterval(start: try at(11, "00:10"), end: try at(11, "08:00")),
      "clocked in before midnight, started after it")
    XCTAssertEqual(
      try review((at(11, "00:10"), at(11, "08:30")), start: "23:50", end: "08:00"),
      DateInterval(start: try at(10, "23:50"), end: try at(11, "08:00")),
      "clocked in after midnight, started before it")
    XCTAssertEqual(
      try review((at(10, "22:00"), at(11, "00:20")), start: "21:00", end: "23:45"),
      DateInterval(start: try at(10, "21:00"), end: try at(10, "23:45")))
    XCTAssertEqual(
      try review((at(11, "08:00"), at(11, "16:00")), start: "12:00", end: "20:00"),
      DateInterval(start: try at(11, "12:00"), end: try at(11, "20:00")))
    XCTAssertEqual(
      try review((at(10, "08:00"), at(11, "07:00")), start: "08:05", end: "16:00"),
      DateInterval(start: try at(10, "08:05"), end: try at(10, "16:00")),
      "a clock-out that was forgotten until the next morning")
  }

  internal func testAnOpenClockSessionComesBeforeARunningShiftUntilItExpires() throws {
    let now: Date = try XCTUnwrap(Date.fromDateAndTime("2026-03-03", time: "01:00"))
    let night: ShiftWithComputations = TestFixtures.computedShift(
      id: "night", shiftDate: "2026-03-02", startTime: "22:00", endTime: "06:00", gross: 1_600)
    let later: ShiftWithComputations = TestFixtures.computedShift(
      id: "later", shiftDate: "2026-03-03", startTime: "08:00", endTime: "16:00", gross: 1_600)
    func session(startedHoursAgo hours: Double) -> TemporaryClockSession {
      let start: Date = now.addingTimeInterval(-hours * 3_600)
      return TemporaryClockSession(
        id: "clock-1", userId: "user-1", jobId: nil, startedAt: start, createdAt: start)
    }

    let clockedIn: ActiveWork? = ActiveWork.find(
      session: session(startedHoursAgo: 1), shifts: [later, night], at: now)
    let expired: ActiveWork? = ActiveWork.find(
      session: session(startedHoursAgo: 25), shifts: [later, night], at: now)
    let idle: ActiveWork? = ActiveWork.find(session: nil, shifts: [later], at: now)

    guard case .clockedIn(let open) = clockedIn else {
      return XCTFail("\(String(describing: clockedIn))")
    }
    XCTAssertEqual(open.id, "clock-1")
    guard case .onShift(let running) = expired else {
      return XCTFail("\(String(describing: expired))")
    }
    XCTAssertEqual(running.id, "night")
    XCTAssertNil(idle)
  }

  deinit {
    // Required by SwiftLint for XCTestCase subclasses.
  }
}
