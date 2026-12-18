import XCTest

@testable import Tidex

/// Siri adds and moves shifts with a day and two clock times, and must store them the way the
/// Add Shift screen does.
final class ShiftScheduleTests: XCTestCase {
  private func time(_ hhmm: String) throws -> Date {
    try XCTUnwrap(Date.fromDateAndTime("2026-01-01", time: hhmm))
  }

  private func day(_ iso: String) throws -> Date {
    try XCTUnwrap(Date.fromISODateString(iso))
  }

  func testAnEndBeforeTheStartIsOnTheNextDay() throws {
    let night = ShiftSchedule(
      day: try day("2026-11-06"), start: try time("22:00"), end: try time("06:00"))

    XCTAssertEqual(night.shiftDate, "2026-11-06")
    XCTAssertEqual(night.interval?.end, Date.fromDateAndTime("2026-11-07", time: "06:00"))
  }

  func testAnEndAtMidnightIsStoredAs2400OnTheShiftsDay() throws {
    let evening = ShiftSchedule(
      day: try day("2026-11-06"), start: try time("16:00"), end: try time("00:00"))

    XCTAssertEqual(evening.endTime, "24:00")
    XCTAssertEqual(evening.interval?.duration, 8 * 3_600)
  }

  func testMovingOnlyTheStartKeepsTheLengthAcrossMidnight() throws {
    let night = ShiftSchedule(shiftDate: "2026-11-06", startTime: "22:00", endTime: "06:00")

    let later = night.moved(to: nil, start: try time("23:30"), end: nil)
    let nextWeek = night.moved(to: try day("2026-11-13"), start: nil, end: nil)
    let shorter = night.moved(to: nil, start: nil, end: try time("04:00"))

    XCTAssertEqual(
      later, ShiftSchedule(shiftDate: "2026-11-06", startTime: "23:30", endTime: "07:30"))
    XCTAssertEqual(
      nextWeek, ShiftSchedule(shiftDate: "2026-11-13", startTime: "22:00", endTime: "06:00"))
    XCTAssertEqual(shorter.interval?.duration, 6 * 3_600)
  }

  func testMovingAnEveningShiftToEndAtMidnightKeepsItOnItsDay() throws {
    let evening = ShiftSchedule(shiftDate: "2026-11-06", startTime: "15:00", endTime: "23:00")

    let moved = evening.moved(to: nil, start: try time("16:00"), end: nil)

    XCTAssertEqual(moved.endTime, "24:00")
    XCTAssertEqual(moved.interval?.end, Date.fromDateAndTime("2026-11-07", time: "00:00"))
  }

  // MARK: - An end at midnight reads 24:00

  func testAMidnightEndReads2400() {
    XCTAssertEqual(ShiftCardFormatter.closingTime("00:00"), "24:00")
    XCTAssertEqual(ShiftCardFormatter.closingTime("00:00:00"), "24:00")
    XCTAssertEqual(ShiftCardFormatter.closingTime("24:00"), "24:00")
    XCTAssertEqual(ShiftCardFormatter.closingTime("06:00"), "06:00")
    XCTAssertEqual(
      ShiftCardFormatter.localizedTimeRange(
        start: "16:00", end: "00:00", locale: Locale(identifier: "nb_NO")),
      "16:00–24:00")
  }

  func testABreakdownRowEndsAt2400AndMarksTheNextDayWithASuperscript() {
    XCTAssertEqual(SupplementSegment.formatTime(1_440, isEnd: true), "24:00")
    XCTAssertEqual(SupplementSegment.formatTime(1_440), "00:00⁺¹")
    XCTAssertEqual(SupplementSegment.formatTime(1_500, isEnd: true), "01:00⁺¹")
    XCTAssertEqual(SupplementSegment.formatTime(2_880, isEnd: true), "24:00⁺¹")
    XCTAssertEqual(SupplementSegment.formatTime(1_260, isEnd: true), "21:00")
  }

  func testA2400EndIsMidnightAtTheCloseOfTheDay() throws {
    let zone = try XCTUnwrap(TimeZone(identifier: "Europe/Oslo"))
    let end = try XCTUnwrap(
      FormatterCache.shiftDateTime(date: "2026-12-18", time: "24:00", timeZone: zone))
    let nextMidnight = try XCTUnwrap(
      FormatterCache.shiftDateTime(date: "2026-12-19", time: "00:00", timeZone: zone))
    XCTAssertEqual(end, nextMidnight)
  }

  func testClockingOutAtMidnightStores2400() throws {
    let midnight = try time("00:00")
    XCTAssertEqual(ClockSessionRules.endTimeString(from: midnight, start: "18:00"), "24:00")
    XCTAssertEqual(ClockSessionRules.endTimeString(from: midnight, start: "00:00"), "00:00")
    XCTAssertEqual(
      ClockSessionRules.endTimeString(from: try time("02:15"), start: "18:00"), "02:15")
  }

  func testAFriendsShiftThatEndsAtMidnightIsNotDatedOnTheNextDay() throws {
    let interval = try XCTUnwrap(
      SharedShiftInterval(
        date: "2026-09-14", startTime: "16:00", endTime: "24:00",
        timeZoneIdentifier: "Europe/Oslo"))
    let oslo = try XCTUnwrap(TimeZone(identifier: "Europe/Oslo"))
    let locale = Locale(identifier: "en_GB")
    let dated = interval.datedTimeRange(in: oslo, locale: locale)
    XCTAssertTrue(dated.hasSuffix("16:00 – 24:00"), dated)
    XCTAssertFalse(dated.contains("15"), dated)
  }
}
