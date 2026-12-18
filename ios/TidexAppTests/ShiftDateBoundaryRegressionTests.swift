import XCTest

@testable import Tidex

final class ShiftDateBoundaryRegressionTests: XCTestCase {
  // MARK: - Recurring end condition

  func testMonthsEndConditionIncludesOccurrenceOnTheEndDate() {
    // Weekly on Mondays from 2 Feb 2026 for one month ends on Monday 2 Mar 2026.
    let recurring = RecurringShiftRow(
      id: "weekly", user_id: "user-1", job_id: nil,
      start_time: "08:00", end_time: "16:00", repeat_interval_weeks: 0,
      selected_days: ["1": "2026-02-02"], end_condition: .months(value: 1), exclusions: nil,
      date_specific_pause_windows: nil, date_specific_supplements: nil
    )

    let march = RecurringShiftGenerator.generateVirtualShiftsForMonth(
      year: 2_026, month: 3, recurring: recurring)

    XCTAssertEqual(march.map(\.date), ["2026-03-02"])
  }

  // MARK: - 24:00 time fields

  func testEndTimeOf2400ParsesForEditingAndRoundTrips() throws {
    let day = try XCTUnwrap(Date.fromISODateString("2026-09-27"))
    let midnight = try XCTUnwrap(ShiftTimeFieldFormat.pickerDate(from: "24:00:00", on: day))
    let calendar = Calendar(identifier: .gregorian)

    XCTAssertEqual(calendar.component(.hour, from: midnight), 0)
    XCTAssertEqual(calendar.component(.minute, from: midnight), 0)
    let evening = try XCTUnwrap(ShiftTimeFieldFormat.pickerDate(from: "16:00", on: day))
    XCTAssertEqual(ShiftTimeFieldFormat.storedEndTime(from: midnight, start: evening), "24:00")
    XCTAssertEqual(ShiftTimeFieldFormat.storedEndTime(from: midnight, start: midnight), "00:00")
  }

  func testDayCellShowsAMidnightEndAs2400HoweverItWasStored() throws {
    for stored in ["00:00", "24:00"] {
      let hours = try XCTUnwrap(HoursData(spanning: [("16:00", stored)]))
      XCTAssertEqual(hours.end, "24:00", stored)
      XCTAssertFalse(hours.crossesMidnight, stored)
    }
    let overnight = try XCTUnwrap(HoursData(spanning: [("22:00", "00:30")]))
    XCTAssertEqual(overnight.end, "00:30")
    XCTAssertTrue(overnight.crossesMidnight)
  }

  func testShiftEndingAtMidnightShows2400HoweverItWasStored() throws {
    let locale = Locale(identifier: "nb_NO")
    let intervals = try [
      ("16:00", "24:00"), ("16:00", "00:00"), ("00:00", "00:00"), ("22:00", "00:30"),
    ].map { start, end in
      try XCTUnwrap(
        SharedShiftInterval(
          date: "2026-12-01", startTime: start, endTime: end, timeZoneIdentifier: "Europe/Oslo"))
    }
    XCTAssertEqual(
      intervals.map { $0.timeRange(in: $0.timeZone, locale: locale) },
      ["16:00 – 24:00", "16:00 – 24:00", "00:00 – 24:00", "22:00 – 00:30"])
    // The friend card marks only the last one as ending the next day.
    XCTAssertEqual(intervals.map { $0.endsNextDay(in: $0.timeZone) }, [false, false, false, true])
  }

  func testEditedTimeReplacesStored2400() throws {
    let day = try XCTUnwrap(Date.fromISODateString("2026-09-27"))
    let edited = try XCTUnwrap(ShiftTimeFieldFormat.pickerDate(from: "22:30", on: day))

    let evening = try XCTUnwrap(ShiftTimeFieldFormat.pickerDate(from: "16:00", on: day))
    XCTAssertEqual(ShiftTimeFieldFormat.storedEndTime(from: edited, start: evening), "22:30")
    XCTAssertNil(ShiftTimeFieldFormat.pickerDate(from: "25:00", on: day))
  }

  // MARK: - Locale/calendar independence

  /// A machine "yyyy-MM-dd" formatter built from the device's current locale/calendar (the bug
  /// this guards against) misinterprets the year under a Thai locale with the Buddhist calendar,
  /// because BE year 2026 is CE year 1483. `Date.fromISODateString` must keep parsing "2026-09-28"
  /// as Gregorian 2026 regardless.
  func testISODateParsingIsIndependentOfDeviceCalendar() throws {
    let buggyFormatter = DateFormatter()
    buggyFormatter.locale = Locale(identifier: "th_TH")
    buggyFormatter.calendar = Calendar(identifier: .buddhist)
    buggyFormatter.dateFormat = "yyyy-MM-dd"
    let buggyParsed = try XCTUnwrap(buggyFormatter.date(from: "2026-09-28"))
    var gregorian = Calendar(identifier: .gregorian)
    gregorian.timeZone = try XCTUnwrap(TimeZone(identifier: "UTC"))
    XCTAssertNotEqual(gregorian.component(.year, from: buggyParsed), 2_026)

    let fixedParsed = try XCTUnwrap(
      Date.fromISODateString("2026-09-28", in: try XCTUnwrap(TimeZone(identifier: "UTC"))))
    XCTAssertEqual(gregorian.component(.year, from: fixedParsed), 2_026)
    XCTAssertEqual(
      fixedParsed.toISODateString(in: try XCTUnwrap(TimeZone(identifier: "UTC"))), "2026-09-28")
  }

  /// A machine "HH:mm" formatter built from an Arabic locale renders native-script digits, so the
  /// resulting string no longer round-trips as "14:30". `FormatterCache.hourMinuteFormatter`
  /// (POSIX locale) must always produce Western digits for storage/comparison.
  func testHourMinuteFormattingIsIndependentOfDeviceLocale() throws {
    let timeZone = try XCTUnwrap(TimeZone(identifier: "UTC"))
    let time = try XCTUnwrap(
      FormatterCache.hourMinuteFormatter(timeZone: timeZone).date(from: "14:30"))

    let buggyFormatter = DateFormatter()
    buggyFormatter.locale = Locale(identifier: "ar_SA")
    buggyFormatter.calendar = Calendar(identifier: .gregorian)
    buggyFormatter.timeZone = timeZone
    buggyFormatter.dateFormat = "HH:mm"
    XCTAssertNotEqual(buggyFormatter.string(from: time), "14:30")

    XCTAssertEqual(time.toHourMinuteString(in: timeZone), "14:30")
  }

  // MARK: - Wage timeline dates

  func testWageTimelineEndsPreviousPeriodTheDayBeforeTheNextStarts() {
    let entries = WageTimelineProcessor.processSnapshots(
      [
        TestFixtures.wageSnapshot(id: "baseline"),
        TestFixtures.wageSnapshot(id: "march", fromDate: "2026-03-01"),
      ],
      locale: Locale(identifier: "en_US"),
      currency: "kr"
    )

    XCTAssertEqual(entries.first { $0.id == "baseline" }?.endDate, "2026-02-28")
  }

  /// A tax change on 1 January ends the tax rate's range, not the supplements', which carry on.
  func testSettingRangeSpansEntriesThatKeepTheSetting() {
    let locale = Locale(identifier: "en_US")
    let night = SupplementRule(days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45)
    let snapshots = [
      TestFixtures.wageSnapshot(
        id: "baseline", supplements: [night], taxEnabled: true, taxPercentage: 5),
      TestFixtures.wageSnapshot(
        id: "december", fromDate: "2026-12-01", supplements: [night], taxEnabled: true,
        taxPercentage: 5),
      TestFixtures.wageSnapshot(
        id: "january", fromDate: "2027-01-01", supplements: [night], taxEnabled: true,
        taxPercentage: 9),
    ]
    let december = snapshots[1]

    XCTAssertEqual(
      WageTimelineProcessor.dateRange(
        of: .supplements, at: december, in: snapshots, locale: locale),
      String(localized: .settingsPayPeriodAllShifts))
    XCTAssertEqual(
      WageTimelineProcessor.dateRange(of: .tax, at: december, in: snapshots, locale: locale),
      String(
        localized: .settingsPayPeriodThrough(
          WageTimelineProcessor.formatDate("2026-12-31", locale: locale))))
    XCTAssertEqual(
      WageTimelineProcessor.dateRange(of: .tax, at: snapshots[2], in: snapshots, locale: locale),
      String(
        localized: .settingsPayPeriodFrom(
          WageTimelineProcessor.formatDate("2027-01-01", locale: locale))))
  }

  /// A break taken a set time into the shift says when, besides which shifts get it.
  func testBreakSummaryNamesWhereTheBreakIsTaken() {
    let summary = PaySettingsSummary(currency: "kr")
    let fixed = TestFixtures.wageSnapshot(
      breakEnabled: true, breakMethod: "fixed_offset", breakThresholdHours: 5.5,
      breakDeductionMinutes: 30, breakOffsetMinutes: 120)
    let proportional = TestFixtures.wageSnapshot(
      breakEnabled: true, breakMethod: "proportional", breakThresholdHours: 5.5,
      breakDeductionMinutes: 30)

    XCTAssertNotEqual(summary.breaks(fixed), summary.breaks(proportional))
    XCTAssertTrue(summary.breaks(fixed).contains("2"), summary.breaks(fixed))
    XCTAssertTrue(summary.breaks(fixed).contains("5"), summary.breaks(fixed))
  }
}

extension ShiftDateBoundaryRegressionTests {
  func testSharedRecurringEndWindowIncludesFinalCalendarDayAndPreservesOwnerNotes() throws {
    for (anchor, condition) in [
      ("2026-02-02", EndCondition.months(value: 1)),
      ("2025-03-02", EndCondition.years(value: 1)),
    ] {
      let recurring = RecurringShiftRow(
        id: "weekly", user_id: "user-1", start_time: "08:00", end_time: "10:00",
        repeat_interval_weeks: 0, selected_days: ["1": anchor], end_condition: condition,
        exclusions: nil, date_specific_notes: ["2026-03-02": "Private note"])
      let encoder = JSONEncoder()
      let decoder = JSONDecoder()
      let payload = SharingRPCPayloadInput(
        ownerId: "user-1", showEarnings: true,
        settings: try decoder.decode(SharingRPCUserSettings.self, from: Data("{}".utf8)),
        shifts: [],
        recurringShifts: [
          try decoder.decode(SharingRPCRecurringShiftRow.self, from: encoder.encode(recurring))
        ],
        snapshots: [], jobs: [])
      let shared = SharingComputeCore.computeMonthShifts(
        payload: payload, year: 2_026, month: 3, mode: .visible)
      XCTAssertEqual(shared.map(\.shiftDate), ["2026-03-02"])
      let owner = PayrollEngine.computeShiftsForMonth(
        .init(
          year: 2_026, month: 3, shifts: [], recurring: [recurring], snapshots: [], settings: nil,
          jobs: []))
      XCTAssertEqual(owner.map(\.shiftDate), ["2026-03-02"])
      XCTAssertEqual(owner.first?.note, "Private note")
    }
  }
}
