import XCTest

@testable import Tidex

final class OvertimeRatesTests: XCTestCase {
  private let everyHour = OvertimeRate(
    days: .week(OvertimeRate.allDays, alsoOnHolidays: false), start: 0, end: 1_440, percent: 50)
  private let holidays = OvertimeRate(days: .publicHolidays, start: 0, end: 1_440, percent: 50)

  func testNightRatePaysUntilMorningOnTheDayAfterEachChosenDay() throws {
    let night = OvertimeRate(
      days: .week(Set(1...5), alsoOnHolidays: false), start: 21 * 60, end: 6 * 60, percent: 100)
    let rules = OvertimeRates.replacing(
      nil, with: night, in: OvertimeRates.oneRate.map { OvertimeRuleDraft($0) })
    let config = OvertimeConfig(
      enabled: true, weeklyThresholdHours: 1, rules: rules.map { $0.toRule() })
    XCTAssertNotNil(config.runtimeEnabledConfig)
    let wage = TestFixtures.wageSnapshot(
      hourlyWage: 200, breakEnabled: false, jobId: "job-a", overtime: config)

    let result = compute(
      [
        TestFixtures.shift(
          id: "mon", shiftDate: "2026-02-02", startTime: "08:00", endTime: "09:00", jobId: "job-a"),
        TestFixtures.shift(
          id: "fri", shiftDate: "2026-02-06", startTime: "22:00", endTime: "02:00", jobId: "job-a"),
        TestFixtures.shift(
          id: "sat", shiftDate: "2026-02-07", startTime: "22:00", endTime: "00:00", jobId: "job-a"),
      ], wage: wage)

    // Friday night runs into Saturday morning at the night rate. Saturday night has no night rate.
    let friday = try XCTUnwrap(result.first { $0.id == "fri" }).computed
    let saturday = try XCTUnwrap(result.first { $0.id == "sat" }).computed
    XCTAssertEqual(friday.overtimeMinutes, 240, accuracy: 0.001)
    XCTAssertEqual(friday.supplementPay, 800, accuracy: 0.001)
    XCTAssertEqual(saturday.supplementPay, 200, accuracy: 0.001)
  }

  func testNightRateListsAsOneRowAndDeletesBothHalves() throws {
    let night = OvertimeRate(
      days: .week(Set(1...5), alsoOnHolidays: false), start: 21 * 60, end: 6 * 60, percent: 100)
    let drafts = (everyHour.rules() + night.rules() + holidays.rules()).map {
      OvertimeRuleDraft($0)
    }

    let rows = OvertimeRates.rows(drafts)

    XCTAssertEqual(rows.map(\.rate), [everyHour, night, holidays])
    let deleted = OvertimeRates.replacing(rows[1], with: nil, in: drafts)
    XCTAssertEqual(deleted.map { $0.toRule() }, everyHour.rules() + holidays.rules())
  }

  func testUnchangedRatesKeepEveryAgreementRuleAsSaved() throws {
    let overtime = try agreementOvertime()
    let drafts = overtime.rules.map { OvertimeRuleDraft($0) }

    let rows = OvertimeRates.rows(drafts)
    var resaved = drafts
    for row in rows {
      resaved = OvertimeRates.replacing(row, with: row.rate, in: resaved)
    }

    XCTAssertEqual(rows.count, overtime.rules.filter { $0.dates == nil }.count)
    XCTAssertEqual(rows.last?.rate?.days, .publicHolidays)
    XCTAssertEqual(resaved.map { $0.toRule() }, overtime.rules)
  }

  func testChangingOneAgreementRateLeavesTheOthersInPlace() throws {
    let overtime = try agreementOvertime()
    let drafts = overtime.rules.map { OvertimeRuleDraft($0) }
    let day = try XCTUnwrap(OvertimeRates.rows(drafts).first { $0.rate?.start == 6 * 60 })
    var cheaper = try XCTUnwrap(day.rate)
    cheaper.percent = 40

    let changed = OvertimeRates.replacing(day, with: cheaper, in: drafts).map { $0.toRule() }

    let index = try XCTUnwrap(drafts.firstIndex { $0.id == day.id })
    XCTAssertEqual(changed.count, overtime.rules.count)
    XCTAssertEqual(changed[index].percent, 40)
    for offset in overtime.rules.indices where offset != index {
      XCTAssertEqual(changed[offset], overtime.rules[offset])
    }
  }

  func testEveryDayRateAlsoOnHolidaysStillCoversOrdinaryDays() {
    var rate = everyHour
    rate.days = .week(OvertimeRate.allDays, alsoOnHolidays: true)
    let rules = rate.rules() + holidays.rules()

    XCTAssertNil(OvertimeRates.firstGap(in: rules))
    XCTAssertNotNil(
      OvertimeConfig(enabled: true, weeklyThresholdHours: 40, rules: rules).runtimeEnabledConfig)
  }

  func testGapNamesHoursPayrollWouldNotPay() {
    let weekdays = OvertimeRate(
      days: .week(Set(1...6), alsoOnHolidays: false), start: 0, end: 1_440, percent: 50)
    let cases: [([OvertimeRule], OvertimeRates.Gap?)] = [
      (OvertimeRates.oneRate, nil),
      (OvertimeConfig.seededDefaults.rules, nil),
      (weekdays.rules() + holidays.rules(), .day(7, start: 0, end: 1_440)),
      (everyHour.rules(), .publicHolidays),
    ]
    for (rules, gap) in cases {
      XCTAssertEqual(OvertimeRates.firstGap(in: rules), gap)
      let config = OvertimeConfig(enabled: true, weeklyThresholdHours: 40, rules: rules)
      XCTAssertEqual(config.runtimeEnabledConfig == nil, gap != nil)
    }
  }

  func testHourlyPayIsWhatPayrollPaysForAnOvertimeHour() throws {
    let percent = 400.0 / 3
    let rules =
      OvertimeRate(
        days: .week(OvertimeRate.allDays, alsoOnHolidays: false), start: 0, end: 1_440,
        percent: percent
      ).rules()
      + OvertimeRate(days: .publicHolidays, start: 0, end: 1_440, percent: percent).rules()
    let config = OvertimeConfig(
      enabled: true, weeklyThresholdHours: 1, rules: rules, premiumBaseMultiplier: 1.054,
      baseRate: 250)
    let wage = TestFixtures.wageSnapshot(
      hourlyWage: 200, breakEnabled: false, jobId: "job-a", overtime: config)

    let shift = try XCTUnwrap(
      compute(
        [
          TestFixtures.shift(
            id: "tue", shiftDate: "2026-02-03", startTime: "08:00", endTime: "10:00",
            jobId: "job-a")
        ], wage: wage
      ).first)

    XCTAssertEqual(
      shift.computed.gross - 200,
      OvertimeRates.hourlyPay(percent: percent, wage: 200, config: config), accuracy: 0.01)
  }

  private func agreementOvertime() throws -> OvertimeConfig {
    let version = try XCTUnwrap(
      TariffCatalogueFixture.load().versions.first { $0.tariff_type_id == "ks_ch4_375" })
    return version.effectiveOvertime
  }

  private func compute(_ shifts: [ShiftRow], wage: WageSnapshot) -> [ShiftWithComputations] {
    PayrollEngine.computeShiftsForMonth(
      PayrollEngine.MonthComputationRequest(
        year: 2_026, month: 2, shifts: shifts, recurring: [], snapshots: [wage],
        settings: UserSettings.defaults(for: "user-1"),
        jobs: [TestFixtures.job(id: "job-a", isDefault: true)]))
  }
}
