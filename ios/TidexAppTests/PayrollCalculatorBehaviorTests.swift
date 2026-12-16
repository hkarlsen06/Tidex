import XCTest

@testable import Tidex

final class PayrollCalculatorBehaviorTests: XCTestCase {
  func testTariffPayRoundsHalfCentsConsistentlyAcrossPeriodSplits() throws {
    let scenarios = [
      HalfCentScenario(184.54, 45, 7, 138.41), HalfCentScenario(185.38, 15, 4, 46.35),
      HalfCentScenario(187.46, 15, 4, 46.87), HalfCentScenario(193.05, 10, 2, 32.18),
      HalfCentScenario(210.81, 30, 9, 105.41), HalfCentScenario(256.14, 45, 3, 192.11),
      HalfCentScenario(193.049999, 10, 2, 32.17),
    ]
    for scenario in scenarios {
      let end = String(format: "08:%02d", scenario.minutes)
      let cut = String(format: "08:%02d", scenario.split)
      let row = TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: end)
      let snapshot = TestFixtures.wageSnapshot(
        hourlyWage: scenario.rate,
        supplements: [
          SupplementRule(days: [1], from: "08:00", to: cut, rate: scenario.rate),
          SupplementRule(days: [1], from: cut, to: end, rate: scenario.rate),
        ], breakEnabled: false)
      let computed = PayrollCalculator.computeShift(row, snapshot: snapshot)
      XCTAssertEqual(computed.basePay, scenario.expected)
      XCTAssertEqual(computed.supplementPay, scenario.expected)
      XCTAssertEqual(
        PayrollCalculator.payTotals(for: [
          WagePeriod(
            fromMin: 0, toMin: Double(scenario.minutes), baseRate: scenario.rate, supplementRate: 0)
        ]).base, scenario.expected)
      let shared = try sharedComputedShift(row, snapshot: snapshot)
      XCTAssertEqual(shared.computed.basePay, scenario.expected)
      XCTAssertEqual(shared.computed.supplementPay, scenario.expected)
    }
  }

  private func sharedComputedShift(
    _ row: ShiftRow, snapshot: WageSnapshot
  ) throws -> SharingComputedShift {
    let encoder = JSONEncoder()
    let decoder = JSONDecoder()
    let payload = SharingRPCPayloadInput(
      ownerId: try XCTUnwrap(row.user_id), showEarnings: true,
      settings: try decoder.decode(SharingRPCUserSettings.self, from: Data("{}".utf8)),
      shifts: [try decoder.decode(SharingRPCShiftRow.self, from: encoder.encode(row))],
      recurringShifts: [],
      snapshots: [
        try decoder.decode(SharingRPCWageSnapshot.self, from: encoder.encode(snapshot))
      ],
      jobs: [])
    return try XCTUnwrap(
      SharingComputeCore.computeShiftsInRange(
        payload: payload, startDate: row.shift_date, endDate: row.shift_date, mode: .visible
      ).first)
  }

  func testOvernightSupplementsFollowTheWeekdayAtEachRuleStart() {
    let saturday = SupplementRule(days: [6], from: "18:00", to: "24:00", rate: 50)
    let sunday = SupplementRule(days: [7], from: "00:00", to: "24:00", rate: 100)
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200, supplements: [saturday, sunday], breakEnabled: false
    )
    let saturdayNight = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-07", startTime: "22:00", endTime: "02:00"),
      snapshot: snapshot
    )
    let sundayNight = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-08", startTime: "22:00", endTime: "02:00"),
      snapshot: snapshot
    )
    XCTAssertEqual(saturdayNight.supplementPay, 300, accuracy: 0.001)
    XCTAssertEqual(saturdayNight.gross, 1_100, accuracy: 0.001)
    XCTAssertEqual(sundayNight.supplementPay, 200, accuracy: 0.001)
  }

  func testEarlyShiftReceivesPreviousDaysOvernightRule() {
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(days: [6], from: "22:00", to: "06:00", rate: 60)
      ], breakEnabled: false)
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-08", startTime: "01:00", endTime: "03:00"),
      snapshot: snapshot
    )
    XCTAssertEqual(computed.supplementPay, 120, accuracy: 0.001)
  }

  func testOverlappingOvernightRulesUseHighestRate() {
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(days: [6], from: "22:00", to: "06:00", rate: 60),
        SupplementRule(days: [7], from: "00:00", to: "24:00", percent: 50),
      ], breakEnabled: false)
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-07", startTime: "23:00", endTime: "03:00"),
      snapshot: snapshot
    )
    XCTAssertEqual(computed.supplementPay, 360, accuracy: 0.001)
  }

  func testOvernightSupplementEditorPreservesWeekdayRatesWhenSavingOverrides() {
    let rules = [
      SupplementRule(days: [6], from: "18:00", to: "24:00", rate: 50),
      SupplementRule(days: [7], from: "00:00", to: "24:00", rate: 100),
    ]
    let editable = ApplicableSupplements.getApplicableSupplements(
      startTime: "22:00", endTime: "02:00", weekday: 6, rules: rules
    )
    let saved = CustomSupplementsData(rules: editable.map { $0.toCustomSupplementRule() })
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(
        shiftDate: "2026-02-07", startTime: "22:00", endTime: "02:00",
        customSupplements: saved),
      snapshot: TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false)
    )
    XCTAssertEqual(computed.supplementPay, 300, accuracy: 0.001)
    XCTAssertEqual(
      ApplicableSupplements.filterToApplicable(
        rules: editable, startTime: "22:00", endTime: "02:00"
      ).count, 2)
  }

  func testEditorShowsPreviousDaysOvernightRule() {
    let editable = ApplicableSupplements.getApplicableSupplements(
      startTime: "01:00", endTime: "03:00", weekday: 7,
      rules: [SupplementRule(days: [6], from: "22:00", to: "06:00", rate: 60)]
    )
    XCTAssertEqual(editable.count, 1)
    XCTAssertEqual(editable.first?.from, "01:00")
    XCTAssertEqual(editable.first?.to, "03:00")
  }

  func testAShiftsCopyOfALocalJobRuleIsACustomRuleWithoutOrigin() {
    let agreement = SupplementRule(days: [1, 2, 3, 4, 5], from: "18:00", to: "24:00", rate: 20)
    let local = SupplementRule(
      days: [1, 2, 3, 4, 5], from: "19:00", to: "23:00", rate: 12, origin: .local)
    let copied = ApplicableSupplements.getApplicableSupplements(
      startTime: "16:00", endTime: "23:00", weekday: 4, rules: [agreement, local])

    XCTAssertEqual(copied.map(\.isCustom), [false, true])
    XCTAssertEqual(copied.map(\.isLocal), [false, true])
    XCTAssertTrue(copied.allSatisfy { $0.sourceRule?.origin == nil })
  }

  func testMinutePrecisionIsPreservedForPayAndAccumulatedHours() {
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "08:01"),
      snapshot: TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false)
    )
    XCTAssertEqual(computed.basePay, 3.33, accuracy: 0.001)
    XCTAssertEqual(computed.paidHours * 60, 1, accuracy: 0.000001)
    XCTAssertEqual(computed.durationHours * 60, 1, accuracy: 0.000001)
    XCTAssertEqual(
      PayrollCalculator.replacingWagePeriods(
        in: computed, with: computed.wagePeriods, overtimeMinutes: 0
      ).basePay, 3.33, accuracy: 0.001)
  }

  func testPeriodSplitsCannotChangeUnchangedRates() {
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "09:00"),
      snapshot: TestFixtures.wageSnapshot(
        hourlyWage: 200,
        supplements: [
          SupplementRule(days: [1], from: "08:00", to: "08:01", rate: 20),
          SupplementRule(days: [1], from: "08:01", to: "08:02", rate: 20),
          SupplementRule(days: [1], from: "08:02", to: "09:00", rate: 20),
        ], breakEnabled: false)
    )
    XCTAssertEqual(computed.basePay, 200, accuracy: 0.001)
    XCTAssertEqual(computed.supplementPay, 20, accuracy: 0.001)
    XCTAssertEqual(computed.gross, 220, accuracy: 0.001)
    XCTAssertEqual(BreakDeductionBreakdown.basePay(for: computed.wagePeriods), 200, accuracy: 0.001)
  }

  func testNoBreakMethodDoesNotClaimUnpaidTime() {
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "16:00"),
      snapshot: TestFixtures.wageSnapshot(
        hourlyWage: 200, breakEnabled: true,
        breakMethod: "none", breakDeductionMinutes: 30)
    )
    XCTAssertEqual(computed.paidHours, 8, accuracy: 0.001)
    XCTAssertEqual(computed.breakAudit.deductedHours, 0, accuracy: 0.001)
    XCTAssertEqual(computed.breakAudit.source, .none)
  }

  func testShortShiftDoesNotClaimAnAutomaticBreak() {
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "10:00"),
      snapshot: TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: true)
    )
    XCTAssertEqual(computed.breakAudit.source, .none)
  }

  func testBreakBreakdownReconcilesRoundedPayComponents() throws {
    let computed = PayrollCalculator.computeShift(
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "18:00", endTime: "18:02"),
      snapshot: TestFixtures.wageSnapshot(
        hourlyWage: 200,
        supplements: [SupplementRule(days: [1], from: "18:00", to: "24:00", rate: 20)],
        breakEnabled: true, breakMethod: "end_of_shift", breakThresholdHours: 0,
        breakDeductionMinutes: 1
      )
    )
    let beforeBreak = PayrollCalculator.payTotals(for: computed.preBreakWagePeriods)
    let deduction = try XCTUnwrap(
      BreakDeductionBreakdown.make(
        originalPeriods: computed.preBreakWagePeriods, adjustedPeriods: computed.wagePeriods
      ))
    XCTAssertEqual(beforeBreak.gross - deduction.totalAmount, computed.gross, accuracy: 0.001)
  }

  func testOvertimeMetadataDecodesOldSharedPeriodsAndRoundTripsNewPeriods() throws {
    let old = Data(#"{"fromMin":480,"toMin":540,"baseRate":200,"supplementRate":20}"#.utf8)
    let decoded = try JSONDecoder().decode(WagePeriod.self, from: old)
    XCTAssertNil(decoded.isOvertime)
    var current = decoded
    current.isOvertime = true
    XCTAssertEqual(
      try JSONDecoder().decode(WagePeriod.self, from: JSONEncoder().encode(current)), current)
  }

  func testSharedCalculationMatchesOwnerForOvernightMinuteAndBreakCases() throws {
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(days: [6], from: "18:00", to: "24:00", rate: 50),
        SupplementRule(days: [7], from: "00:00", to: "24:00", rate: 100),
      ], breakEnabled: true, breakMethod: "none")
    let rows = [
      TestFixtures.shift(shiftDate: "2026-02-07", startTime: "22:00", endTime: "02:00"),
      TestFixtures.shift(shiftDate: "2026-02-08", startTime: "22:00", endTime: "02:00"),
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "08:01"),
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "16:00"),
      TestFixtures.shift(shiftDate: "2026-02-02", startTime: "invalid", endTime: "16:00"),
    ]
    let encoder = JSONEncoder()
    let decoder = JSONDecoder()
    for row in rows {
      let payload = SharingRPCPayloadInput(
        ownerId: try XCTUnwrap(row.user_id), showEarnings: true,
        settings: try decoder.decode(SharingRPCUserSettings.self, from: Data("{}".utf8)),
        shifts: [try decoder.decode(SharingRPCShiftRow.self, from: encoder.encode(row))],
        recurringShifts: [],
        snapshots: [
          try decoder.decode(SharingRPCWageSnapshot.self, from: encoder.encode(snapshot))
        ],
        jobs: []
      )
      let shared = try XCTUnwrap(
        SharingComputeCore.computeShiftsInRange(
          payload: payload, startDate: row.shift_date, endDate: row.shift_date, mode: .visible
        ).first)
      let owner = PayrollCalculator.computeShift(row, snapshot: snapshot)
      XCTAssertEqual(shared.computed.gross, owner.gross, accuracy: 0.001)
      XCTAssertEqual(shared.computed.paidHours, owner.paidHours, accuracy: 0.000001)
      XCTAssertEqual(shared.computed.breakAudit.deductedHours, owner.breakAudit.deductedHours)
      XCTAssertEqual(shared.computed.breakAudit.source, owner.breakAudit.source)
    }
  }

  func testComputeShiftWithEmptyCustomSupplementsDoesNotApplySnapshotSupplements() {
    let shift = TestFixtures.shift(
      shiftDate: "2026-02-02",
      startTime: "19:00",
      endTime: "20:00",
      customSupplements: CustomSupplementsData(rules: [])
    )

    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(days: [1], from: "18:00", to: "24:00", rate: 40, percent: nil)
      ]
    )

    let computed = PayrollCalculator.computeShift(shift, snapshot: snapshot)

    XCTAssertEqual(computed.basePay, 200, accuracy: 0.01)
    XCTAssertEqual(computed.supplementPay, 0, accuracy: 0.01)
    XCTAssertEqual(computed.gross, 200, accuracy: 0.01)
  }

  func testComputeShiftWithCustomPauseWindowsUsesExactClippingInsteadOfAutomaticBreaks() {
    let shift = TestFixtures.shift(
      shiftDate: "2026-02-04",
      startTime: "08:00",
      endTime: "16:00",
      customPauseWindows: CustomPauseWindows(windows: [
        PauseWindow(start: "12:00", end: "12:30")
      ]),
      customSupplements: CustomSupplementsData(rules: [])
    )

    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      breakEnabled: true,
      breakMethod: BreakMethod.endOfShift.rawValue,
      breakThresholdHours: 5.5,
      breakDeductionMinutes: 45
    )

    let computed = PayrollCalculator.computeShift(shift, snapshot: snapshot)

    XCTAssertEqual(computed.durationHours, 8, accuracy: 0.01)
    XCTAssertEqual(computed.paidHours, 7.5, accuracy: 0.01)
    XCTAssertEqual(computed.breakAudit.source, .customPauseWindows)
    XCTAssertEqual(computed.breakAudit.deductedHours, 0.5, accuracy: 0.001)
    XCTAssertEqual(
      computed.breakAudit.appliedPauseWindows,
      [PauseWindow(start: "12:00", end: "12:30")]
    )
  }
}

extension PayrollCalculatorBehaviorTests {
  func testTariffSupplementGroupsAndMinimumsSurviveSharedCalculation() throws {
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(days: [7], from: "21:00", to: "06:00", rate: 28, stackingGroup: "night"),
        SupplementRule(days: [7], from: "00:00", to: "24:00", rate: 48, stackingGroup: "weekend"),
        SupplementRule(
          days: [7], from: "21:00", to: "24:00", percent: 23,
          stackingGroup: "qualification", minimumRate: 73),
      ], breakEnabled: false)
    let row = TestFixtures.shift(
      shiftDate: "2026-02-08", startTime: "22:00", endTime: "23:00")
    let owner = PayrollCalculator.computeShift(row, snapshot: snapshot)
    XCTAssertEqual(owner.supplementPay, 149, accuracy: 0.001)
    let shared = try sharedCalculation(row: row, snapshot: snapshot)
    XCTAssertEqual(shared.computed.gross, owner.gross, accuracy: 0.001)
  }

  func testDatedHolidayEveRuleRetainsItsStartDateAfterMidnight() throws {
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 300,
      supplements: [
        SupplementRule(
          days: Array(1...7), from: "21:00", to: "06:00", percent: 100,
          dates: ["2026-12-24"], percentageBaseRate: 246.22)
      ], breakEnabled: false)
    let row = TestFixtures.shift(
      shiftDate: "2026-12-25", startTime: "02:00", endTime: "03:00")
    XCTAssertEqual(
      PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay, 246.22, accuracy: 0.001
    )
    XCTAssertEqual(
      try sharedCalculation(row: row, snapshot: snapshot).computed.supplementPay,
      246.22, accuracy: 0.001)
    let nextDay = TestFixtures.shift(
      shiftDate: "2026-12-26", startTime: "02:00", endTime: "03:00")
    XCTAssertEqual(PayrollCalculator.computeShift(nextDay, snapshot: snapshot).supplementPay, 0)
  }

  func testHolidayPremiumFollowsShiftStartDateInOwnerAndSharedPay() throws {
    let days = Array(1...7)
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(
          days: days, from: "00:00", to: "24:00", rate: 20,
          excludedShiftStartDates: ["2026-05-01"]),
        SupplementRule(
          days: days, from: "00:00", to: "24:00", percent: 100,
          shiftStartDates: ["2026-05-01"]),
      ], breakEnabled: false)
    for (date, expected) in [("2026-05-01", 1_600.0), ("2026-04-30", 880.0)] {
      let row = TestFixtures.shift(shiftDate: date, startTime: "22:00", endTime: "02:00")
      XCTAssertEqual(
        PayrollCalculator.computeShift(row, snapshot: snapshot).gross, expected, accuracy: 0.001)
      XCTAssertEqual(
        try sharedCalculation(row: row, snapshot: snapshot).computed.gross, expected,
        accuracy: 0.001)
    }
  }

  func testDatedRulesDoNotShiftCalendarDayAcrossAutumnDST() throws {
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200,
      supplements: [
        SupplementRule(days: [6], from: "22:00", to: "06:00", rate: 70, dates: ["2026-10-24"])
      ], breakEnabled: false)
    let row = TestFixtures.shift(
      shiftDate: "2026-10-25", startTime: "02:00", endTime: "03:00")
    XCTAssertEqual(PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay, 70)
    XCTAssertEqual(try sharedCalculation(row: row, snapshot: snapshot).computed.supplementPay, 70)
  }

  func testSupplementEditorPreservesSeparateAdditiveRulesWhenSaving() throws {
    let rules = [
      SupplementRule(days: [7], from: "21:00", to: "24:00", rate: 20, stackingGroup: "night"),
      SupplementRule(days: [7], from: "21:00", to: "24:00", rate: 20, stackingGroup: "weekend"),
    ]
    let projected = ApplicableSupplements.getApplicableSupplements(
      startTime: "22:00", endTime: "23:00", weekday: 7, rules: rules,
      shiftDate: "2026-02-08")
    XCTAssertEqual(projected.count, 2)
    let row = TestFixtures.shift(
      shiftDate: "2026-02-08", startTime: "22:00", endTime: "23:00",
      customSupplements: CustomSupplementsData(rules: projected.map { $0.toCustomSupplementRule() })
    )
    XCTAssertEqual(
      PayrollCalculator.computeShift(
        row, snapshot: TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false)
      ).supplementPay, 40, accuracy: 0.001)
  }

  /// 2026-12-26 is a Saturday and Boxing Day: a +30 kr weekend rule overlaps a +100% holiday rule.
  func testAddOnRuleSumsWithOverlappingSupplementWhileUngroupedRulesCompete() throws {
    func gross(_ weekend: SupplementCombination, _ holiday: SupplementCombination) -> Double {
      let snapshot = TestFixtures.wageSnapshot(
        hourlyWage: 215,
        supplements: [
          SupplementRule(
            days: [6], from: "17:00", to: "21:00", rate: 30, stackingGroup: weekend.stackingGroup),
          SupplementRule(
            days: Array(1...7), from: "17:00", to: "21:00", percent: 100,
            stackingGroup: holiday.stackingGroup),
        ], breakEnabled: false)
      let row = TestFixtures.shift(shiftDate: "2026-12-26", startTime: "17:00", endTime: "21:00")
      return PayrollCalculator.computeShift(row, snapshot: snapshot).gross
    }

    XCTAssertEqual(gross(.highestWins, .newAddOn()), 1_840, accuracy: 0.001)
    XCTAssertEqual(gross(.highestWins, .highestWins), 1_720, accuracy: 0.001)
    XCTAssertEqual(gross(.newAddOn(), .newAddOn()), 1_840, accuracy: 0.001)
  }

  func testTwoAddOnRulesBothAddWhileTwoUngroupedRulesStillCompete() throws {
    func supplementPay(_ first: SupplementCombination, _ second: SupplementCombination) -> Double {
      let snapshot = TestFixtures.wageSnapshot(
        hourlyWage: 200,
        supplements: [
          SupplementRule(
            days: Array(1...7), from: "17:00", to: "21:00", rate: 30,
            stackingGroup: first.stackingGroup),
          SupplementRule(
            days: Array(1...7), from: "18:00", to: "20:00", rate: 20,
            stackingGroup: second.stackingGroup),
        ], breakEnabled: false)
      let row = TestFixtures.shift(shiftDate: "2026-02-02", startTime: "17:00", endTime: "21:00")
      return PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay
    }

    XCTAssertEqual(supplementPay(.newAddOn(), .newAddOn()), 4 * 30 + 2 * 20, accuracy: 0.001)
    XCTAssertEqual(supplementPay(.highestWins, .highestWins), 4 * 30, accuracy: 0.001)
  }

  /// 2026-11-14 is a Saturday. An agreement's night group adds to its calendar group.
  func testAgreementRulesOnACustomJobKeepTheirPayAndARuleTheUserAddsCompetesAsShown() throws {
    let agreement = [
      SupplementRule(
        days: Array(1...7), from: "21:00", to: "06:00", rate: 25, stackingGroup: "night"),
      SupplementRule(days: [6], from: "00:00", to: "24:00", rate: 40, stackingGroup: "calendar"),
      SupplementRule(days: [7], from: "00:00", to: "24:00", rate: 60, stackingGroup: "calendar"),
    ]
    let userRule = SupplementRule(days: [6], from: "20:00", to: "22:00", rate: 50)
    func supplementPay(_ rules: [SupplementRule]) -> Double {
      let snapshot = TestFixtures.wageSnapshot(
        hourlyWage: 200, supplements: rules, breakEnabled: false)
      let row = TestFixtures.shift(shiftDate: "2026-11-14", startTime: "20:00", endTime: "22:00")
      return PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay
    }

    let custom = agreement.withUserCombinations()
    XCTAssertEqual(supplementPay(agreement), 2 * 40 + 25, accuracy: 0.001)
    XCTAssertEqual(supplementPay(custom), 2 * 40 + 25, accuracy: 0.001)
    XCTAssertEqual(supplementPay(custom + [userRule]), 2 * 50 + 25, accuracy: 0.001)
    XCTAssertEqual(custom.map(\.combination.isAddsOnTop), [true, false, false])
    XCTAssertEqual(custom.withUserCombinations(), custom)

    let withUngrouped = [userRule] + agreement
    XCTAssertEqual(
      supplementPay(withUngrouped.withUserCombinations()), supplementPay(withUngrouped),
      accuracy: 0.001)
    XCTAssertEqual(
      withUngrouped.withUserCombinations().map(\.combination.isAddsOnTop),
      [false, true, true, true])
  }

  func testSupplementCombinationRoundTripsThroughStackingGroup() {
    XCTAssertEqual(SupplementCombination(stackingGroup: nil), .highestWins)
    XCTAssertEqual(SupplementCombination(stackingGroup: ""), .highestWins)
    XCTAssertNil(SupplementCombination.highestWins.stackingGroup)
    XCTAssertEqual(SupplementCombination(stackingGroup: "night"), .agreement("night"))
    XCTAssertEqual(SupplementCombination.agreement("night").stackingGroup, "night")
    XCTAssertEqual(SupplementCombination(stackingGroup: "add-on:abc"), .addsOnTop("add-on:abc"))
    XCTAssertEqual(SupplementCombination.addsOnTop("add-on:abc").stackingGroup, "add-on:abc")

    let fresh = SupplementCombination.newAddOn()
    XCTAssertTrue(fresh.isAddsOnTop)
    XCTAssertEqual(SupplementCombination(stackingGroup: fresh.stackingGroup), fresh)
    XCTAssertNotEqual(fresh, .newAddOn())
  }

  func testSwitchingAnAddOnKeepsItsGroupAndAgreementGroupsNeverChange() {
    let on = SupplementCombination.highestWins.settingAddsOnTop(true)
    XCTAssertTrue(on.isAddsOnTop)
    XCTAssertEqual(on.settingAddsOnTop(true), on)
    XCTAssertEqual(on.settingAddsOnTop(false), .highestWins)
    XCTAssertEqual(SupplementCombination.highestWins.settingAddsOnTop(false), .highestWins)
    XCTAssertEqual(
      SupplementCombination.agreement("night").settingAddsOnTop(true), .agreement("night"))
    XCTAssertEqual(
      SupplementCombination.agreement("night").settingAddsOnTop(false), .agreement("night"))
  }

  func testEditorModelsCarryTheCombinationIntoStorage() {
    var shiftRule = CustomSupplementRuleWithId(from: "17:00", to: "21:00", percent: 100)
    XCTAssertEqual(shiftRule.combination, .highestWins)
    XCTAssertNil(shiftRule.toCustomSupplementRule().stackingGroup)
    shiftRule.combination = shiftRule.combination.settingAddsOnTop(true)
    let stored = shiftRule.toCustomSupplementRule()
    XCTAssertEqual(stored.combination, shiftRule.combination)
    XCTAssertEqual(CustomSupplementRuleWithId(from: stored).combination, shiftRule.combination)

    var jobRule = OnboardingSupplementRule(days: [6], fromTime: "17:00", toTime: "21:00")
    jobRule.combination = .newAddOn()
    XCTAssertEqual(jobRule.toSupplementRule().combination, jobRule.combination)
    jobRule.value = 40
    XCTAssertEqual(jobRule.toSupplementRule().combination, jobRule.combination)
  }

  /// 24 December 2026 is a Thursday and not a holiday. 25 and 26 December are, 27 December is not.
  func testHolidayWindowFollowsWhichDaysOfTheShiftAreHolidays() {
    func window(_ date: String, _ start: String, _ end: String) -> [String]? {
      HolidaySupplementSuggestion.holidayWindow(shiftDate: date, startTime: start, endTime: end)
        .map { [$0.from, $0.to] }
    }

    XCTAssertEqual(window("2026-12-26", "09:00", "17:00"), ["09:00", "17:00"])
    XCTAssertEqual(window("2026-12-24", "22:00", "06:00"), ["00:00", "06:00"])
    XCTAssertEqual(window("2026-12-25", "22:00", "06:00"), ["00:00", "24:00"])
    XCTAssertEqual(window("2026-12-26", "22:00", "06:00"), ["22:00", "24:00"])
    XCTAssertEqual(window("2026-12-26", "00:00", "00:00"), ["00:00", "24:00"])
    XCTAssertNil(window("2026-12-24", "09:00", "17:00"))
    XCTAssertNil(window("2026-12-27", "09:00", "17:00"))
    XCTAssertNil(window("2026-12-23", "22:00", "06:00"))
    XCTAssertNil(window("2026-12-27", "22:00", "06:00"))
  }

  func testHolidayWindowPaysExactlyTheHolidayHoursOfAnOvernightShift() throws {
    let snapshot = TestFixtures.wageSnapshot(hourlyWage: 215, breakEnabled: false)
    let holidayHours = [("2026-12-24", 6.0), ("2026-12-25", 8.0), ("2026-12-26", 2.0)]
    for (date, hours) in holidayHours {
      let window = try XCTUnwrap(
        HolidaySupplementSuggestion.holidayWindow(
          shiftDate: date, startTime: "22:00", endTime: "06:00"))
      var rule = CustomSupplementRuleWithId(from: window.from, to: window.to, percent: 100)
      rule.combination = .newAddOn()
      let row = TestFixtures.shift(
        shiftDate: date, startTime: "22:00", endTime: "06:00",
        customSupplements: CustomSupplementsData(rules: [rule.toCustomSupplementRule()]))
      XCTAssertEqual(
        PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay, hours * 215,
        accuracy: 0.001, date)
    }

    let fullDay = try XCTUnwrap(
      HolidaySupplementSuggestion.holidayWindow(
        shiftDate: "2026-12-26", startTime: "00:00", endTime: "00:00"))
    var rule = CustomSupplementRuleWithId(from: fullDay.from, to: fullDay.to, percent: 100)
    rule.combination = .newAddOn()
    let row = TestFixtures.shift(
      shiftDate: "2026-12-26", startTime: "00:00", endTime: "00:00",
      customSupplements: CustomSupplementsData(rules: [rule.toCustomSupplementRule()]))
    XCTAssertEqual(
      PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay, 24 * 215,
      accuracy: 0.001, "a 24-hour shift on a holiday")
  }

  /// Boxing Day 2026. The user took the holiday card for a 10:00–15:00 shift, then moved the start
  /// to 09:00. Taking the card again moves that supplement, so 10:00–15:00 is not paid twice.
  func testHolidayCardMovesTheSupplementWhenTheShiftTimesChange() throws {
    let earlier = HolidaySupplementSuggestion(
      holidayName: "Boxing Day", from: "10:00", to: "15:00"
    ).draftRule()
    let jobRule = CustomSupplementRuleWithId(from: "08:00", to: "20:00", rate: 55, isCustom: false)
    let suggestion = HolidaySupplementSuggestion(
      holidayName: "Boxing Day", from: "09:00", to: "15:00")
    XCTAssertFalse(suggestion.isAccepted(in: [jobRule, earlier]))

    let moved = try XCTUnwrap(suggestion.earlierRule(in: [jobRule, earlier], savedWindow: nil))
    XCTAssertEqual(moved.id, earlier.id)
    let expected = 6 * 55 + 6 * 200.0
    XCTAssertEqual(
      try boxingDaySupplementPay([jobRule, earlier].map { $0.id == moved.id ? moved : $0 }),
      expected, accuracy: 0.001)
    // Two holiday rules from the card still pay their shared hours once.
    XCTAssertEqual(
      try boxingDaySupplementPay([jobRule, earlier, suggestion.draftRule()]), expected,
      accuracy: 0.001)

    // Before 3.5.0 the card gave its rule a group of its own. A +100% rule on top over exactly
    // the saved shift's holiday hours is that rule.
    var legacy = CustomSupplementRuleWithId(from: "10:00", to: "15:00", percent: 100)
    legacy.combination = .newAddOn()
    let movedLegacy = try XCTUnwrap(
      suggestion.earlierRule(in: [jobRule, legacy], savedWindow: ("10:00", "15:00")))
    XCTAssertEqual(movedLegacy.id, legacy.id)
    XCTAssertEqual(
      try boxingDaySupplementPay([jobRule, movedLegacy]), expected, accuracy: 0.001)
  }

  /// The card changes only a rule it added, never another one the user added, even at +100% on
  /// top.
  func testHolidayCardLeavesTheUsersOwnRules() {
    var evening = CustomSupplementRuleWithId(from: "18:00", to: "24:00", percent: 100)
    evening.combination = .newAddOn()
    var ownHoliday = CustomSupplementRuleWithId(from: "00:00", to: "24:00", percent: 100)
    ownHoliday.combination = .newAddOn()
    var half = CustomSupplementRuleWithId(from: "00:00", to: "02:00", percent: 50)
    half.combination = .newAddOn()
    let suggestion = HolidaySupplementSuggestion(
      holidayName: "New Year's Day", from: "00:00", to: "03:00")
    XCTAssertNil(
      suggestion.earlierRule(in: [evening, ownHoliday, half], savedWindow: ("00:00", "02:00")))
  }

  private func boxingDaySupplementPay(_ rules: [CustomSupplementRuleWithId]) throws -> Double {
    let row = TestFixtures.shift(
      shiftDate: "2026-12-26", startTime: "09:00", endTime: "15:00",
      customSupplements: CustomSupplementsData(rules: rules.map { $0.toCustomSupplementRule() }))
    let snapshot = TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false)
    return PayrollCalculator.computeShift(row, snapshot: snapshot).supplementPay
  }

  private func sharedCalculation(row: ShiftRow, snapshot: WageSnapshot) throws
    -> SharingComputedShift
  {
    let encoder = JSONEncoder()
    let decoder = JSONDecoder()
    let payload = SharingRPCPayloadInput(
      ownerId: try XCTUnwrap(row.user_id), showEarnings: true,
      settings: try decoder.decode(SharingRPCUserSettings.self, from: Data("{}".utf8)),
      shifts: [try decoder.decode(SharingRPCShiftRow.self, from: encoder.encode(row))],
      recurringShifts: [],
      snapshots: [try decoder.decode(SharingRPCWageSnapshot.self, from: encoder.encode(snapshot))],
      jobs: [])
    return try XCTUnwrap(
      SharingComputeCore.computeShiftsInRange(
        payload: payload, startDate: row.shift_date, endDate: row.shift_date, mode: .visible
      ).first)
  }

}

private struct HalfCentScenario {
  let rate: Double
  let minutes: Int
  let split: Int
  let expected: Double

  init(_ rate: Double, _ minutes: Int, _ split: Int, _ expected: Double) {
    self.rate = rate
    self.minutes = minutes
    self.split = split
    self.expected = expected
  }
}
