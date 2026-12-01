import XCTest

@testable import Tidex

final class PayrollTotalsTests: XCTestCase {
  func testSharedShiftsUseTheSamePayoutTaxAsTheirOwner() throws {
    for scenario in sharedTaxScenarios {
      let settings = try JSONDecoder().decode(
        UserSettings.self,
        from: JSONSerialization.data(withJSONObject: [
          "user_id": "user-1", "theme": "system",
          "half_tax_month": scenario.halfTaxMonth.map { $0 as Any } ?? NSNull(),
        ]))
      let snapshots = [
        TestFixtures.wageSnapshot(
          taxEnabled: true, taxPercentage: 20, breakEnabled: false,
          jobId: scenario.jobs.first?.id),
        TestFixtures.wageSnapshot(
          fromDate: "2026-11-01", taxEnabled: true, taxPercentage: 30,
          breakEnabled: false, jobId: scenario.jobs.first?.id),
      ]
      let row = TestFixtures.shift(
        shiftDate: "2026-10-31", startTime: "22:00", endTime: "02:00",
        jobId: scenario.jobId)
      let owner = try XCTUnwrap(
        PayrollEngine.computeShiftsForMonth(
          .init(
            year: 2_026, month: 10, shifts: [row], recurring: [], snapshots: snapshots,
            settings: settings, jobs: scenario.jobs)
        ).first)
      let shared = try XCTUnwrap(
        sharedShifts(
          row: row, settings: settings, snapshots: snapshots, jobs: scenario.jobs, mode: .visible
        ).first)
      XCTAssertEqual(shared.taxPercentage, scenario.expectedRate)
      XCTAssertEqual(shared.taxPercentage, owner.effectiveTaxPercentage)
      XCTAssertEqual(
        shared.computed.gross * (1 - shared.taxPercentage / 100), owner.netPay, accuracy: 0.001)

      let hidden = try XCTUnwrap(
        sharedShifts(
          row: row, settings: settings, snapshots: snapshots, jobs: scenario.jobs, mode: .hidden
        ).first)
      XCTAssertFalse(hidden.taxEnabled)
      XCTAssertEqual(hidden.taxPercentage, 0)
      XCTAssertEqual(hidden.computed.gross, 0)
    }
  }

  private func sharedShifts(
    row: ShiftRow, settings: UserSettings, snapshots: [WageSnapshot], jobs: [Job],
    mode: SharingRPCMode
  ) throws -> [SharingComputedShift] {
    let encoder = JSONEncoder()
    let decoder = JSONDecoder()
    let payload = SharingRPCPayloadInput(
      ownerId: try XCTUnwrap(row.user_id), showEarnings: true,
      settings: try decoder.decode(SharingRPCUserSettings.self, from: encoder.encode(settings)),
      shifts: [try decoder.decode(SharingRPCShiftRow.self, from: encoder.encode(row))],
      recurringShifts: [],
      snapshots: try snapshots.map {
        try decoder.decode(SharingRPCWageSnapshot.self, from: encoder.encode($0))
      },
      jobs: try jobs.map {
        try decoder.decode(SharingRPCJobRow.self, from: encoder.encode($0))
      })
    return SharingComputeCore.computeShiftsInRange(
      payload: payload, startDate: row.shift_date, endDate: row.shift_date, mode: mode)
  }

  func testWorkplaceTaxSettingsMatchShiftTotalsAndWidgetAmounts() throws {
    let jobs = [
      TestFixtures.job(id: "half-tax", isDefault: true, currency: "kr", halfTaxMonth: 11),
      TestFixtures.job(id: "full-tax", isDefault: false, currency: "$", halfTaxMonth: nil),
    ]
    let snapshots = jobs.map {
      TestFixtures.wageSnapshot(
        id: $0.id, taxEnabled: true, taxPercentage: 30,
        breakEnabled: false, jobId: $0.id)
    }
    let shifts = jobs.enumerated().map { index, job in
      TestFixtures.shift(
        id: job.id, shiftDate: "2026-10-0\(index + 1)",
        startTime: "08:00", endTime: "16:00", jobId: job.id)
    }
    let settings = try JSONDecoder().decode(
      UserSettings.self,
      from: Data(
        #"{"user_id":"user-1","theme":"system","half_tax_month":11}"#.utf8))
    let result = PayrollEngine.computeShiftsForMonth(
      .init(
        year: 2_026, month: 10, shifts: shifts, recurring: [], snapshots: snapshots,
        settings: settings, jobs: jobs))
    let half = try XCTUnwrap(result.first { $0.id == "half-tax" })
    let full = try XCTUnwrap(result.first { $0.id == "full-tax" })

    XCTAssertEqual(half.netPay, 1_360, accuracy: 0.001)
    XCTAssertEqual(half.taxAmount, 240, accuracy: 0.001)
    XCTAssertEqual(full.netPay, 1_120, accuracy: 0.001)
    XCTAssertEqual(half.calculationContext?.wageSnapshotId, "half-tax")
    XCTAssertEqual(half.calculationContext?.scheduledPayoutDate, "2026-11-25")
    XCTAssertEqual(half.calculationContext?.halfTaxApplied, true)
    XCTAssertEqual(full.calculationContext?.halfTaxApplied, false)

    let totals = PayrollEngine.summarizeShiftTotals(
      shifts: result, halfTaxMonth: 11, earningsMonth: 10)
    XCTAssertEqual(totals.net, half.netPay + full.netPay, accuracy: 0.001)

    let widget = NativeWidgetStorage.storedShift(full, jobs: jobs, fallbackCurrency: "kr")
    XCTAssertEqual(widget.currencySymbol, "$")
    XCTAssertEqual(widget.taxRate, 0.3)
    XCTAssertEqual(
      widget.totalGrossEstimate * (1 - (widget.taxRate ?? 0)), full.netPay,
      accuracy: 0.001)
  }

  func testPayoutTaxContextSurvivesOvertimeCalculation() throws {
    let job = TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: 11)
    let snapshot = TestFixtures.wageSnapshot(
      taxEnabled: true, taxPercentage: 20,
      breakEnabled: false, jobId: job.id,
      overtime: OvertimeConfig(
        enabled: true, weeklyThresholdHours: 1,
        rules: OvertimeConfig.seededDefaults.rules))
    let result = PayrollEngine.computeShiftsForMonth(
      .init(
        year: 2_026, month: 10,
        shifts: [
          TestFixtures.shift(
            shiftDate: "2026-10-01", startTime: "08:00", endTime: "10:00",
            jobId: job.id)
        ], recurring: [], snapshots: [snapshot], settings: nil, jobs: [job]))
    let shift = try XCTUnwrap(result.first)
    XCTAssertEqual(shift.grossPay, 500, accuracy: 0.001)
    XCTAssertEqual(shift.effectiveTaxPercentage, 10)
    XCTAssertEqual(shift.netPay, 450, accuracy: 0.001)
  }

  func testSummarizeShiftTotalsAppliesHalfTaxOnPayoutMonth() {
    let taxedOne = TestFixtures.computedShift(
      id: "s1",
      shiftDate: "2026-10-01",
      startTime: "08:00",
      endTime: "16:00",
      gross: 1_000,
      taxEnabled: true,
      taxPercentage: 20
    )
    let taxedTwo = TestFixtures.computedShift(
      id: "s2",
      shiftDate: "2026-10-02",
      startTime: "08:00",
      endTime: "16:00",
      gross: 1_000,
      taxEnabled: true,
      taxPercentage: 20
    )

    let now = Date.fromDateAndTime("2026-10-15", time: "12:00") ?? Date()

    let totals = PayrollEngine.summarizeShiftTotals(
      shifts: [taxedOne, taxedTwo],
      halfTaxMonth: 11,
      earningsMonth: 10,
      now: now
    )

    XCTAssertLessThan(abs(totals.gross - 2_000), 0.01)
    XCTAssertLessThan(abs(totals.net - 1_800), 0.01)
    XCTAssertLessThan(abs(totals.completedGross - 2_000), 0.01)
    XCTAssertLessThan(abs(totals.completedNet - 1_800), 0.01)
  }

  func testSummarizeShiftTotalsRespectsExcludedShiftIds() {
    let first = TestFixtures.computedShift(
      id: "keep",
      shiftDate: "2026-10-01",
      startTime: "08:00",
      endTime: "16:00",
      gross: 1_000,
      taxEnabled: false
    )
    let second = TestFixtures.computedShift(
      id: "exclude",
      shiftDate: "2026-10-01",
      startTime: "12:00",
      endTime: "18:00",
      gross: 900,
      taxEnabled: false
    )

    let now = Date.fromDateAndTime("2026-10-31", time: "12:00") ?? Date()

    let totals = PayrollEngine.summarizeShiftTotals(
      shifts: [first, second],
      excludedShiftIds: ["exclude"],
      halfTaxMonth: nil,
      earningsMonth: 10,
      now: now
    )

    XCTAssertLessThan(abs(totals.gross - 1_000), 0.01)
    XCTAssertLessThan(abs(totals.net - 1_000), 0.01)
  }
}

private struct SharedTaxScenario {
  let jobs: [Job]
  let jobId: String?
  let halfTaxMonth: Int?
  let expectedRate: Double

  init(_ jobs: [Job], _ jobId: String?, _ halfTaxMonth: Int?, _ expectedRate: Double) {
    self.jobs = jobs
    self.jobId = jobId
    self.halfTaxMonth = halfTaxMonth
    self.expectedRate = expectedRate
  }
}

private let sharedTaxScenarios: [SharedTaxScenario] = [
  SharedTaxScenario(
    [TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: 11)], "job", nil, 15),
  SharedTaxScenario(
    [TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: nil)], "job", 11, 30),
  SharedTaxScenario(
    [TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: 11)], nil, nil, 15),
  SharedTaxScenario([], nil, 11, 15),
  SharedTaxScenario([], nil, 12, 30),
  // A calendar month can't be paid before it ends, so this pays in November like the default.
  SharedTaxScenario(
    [
      TestFixtures.job(
        id: "job", isDefault: true, halfTaxMonth: 11,
        payPeriod: .monthly(startDay: 1, payoutMonthOffset: 0))
    ], "job", nil, 15),
  SharedTaxScenario(
    [
      TestFixtures.job(
        id: "job", isDefault: true, halfTaxMonth: 11,
        payPeriod: .monthly(startDay: 16, payoutMonthOffset: 1))
    ], "job", nil, 30),
  SharedTaxScenario(
    [
      TestFixtures.job(
        id: "job", isDefault: true, halfTaxMonth: 11,
        payPeriod: .biweekly(anchorEnd: "2026-10-31", payoutDelayDays: 0))
    ], "job", nil, 20),
]

extension PayrollTotalsTests {
  func testMissingJobSnapshotFallsBackToDefaultJobBeforeLegacyWagesAndTax() throws {
    let settings = UserSettings.defaults(for: "user-1")
    let jobs = [
      TestFixtures.job(id: "default", isDefault: true),
      TestFixtures.job(id: "other", isDefault: false),
    ]
    let row = TestFixtures.shift(
      shiftDate: "2026-02-02", startTime: "08:00", endTime: "10:00", jobId: "other")
    let snapshots = [
      TestFixtures.wageSnapshot(
        id: "legacy", hourlyWage: 100, taxEnabled: true, taxPercentage: 10, breakEnabled: false),
      TestFixtures.wageSnapshot(
        id: "default", hourlyWage: 200, taxEnabled: true, taxPercentage: 20,
        breakEnabled: false, jobId: "default"),
    ]
    let shared = try XCTUnwrap(
      sharedShifts(
        row: row, settings: settings, snapshots: snapshots, jobs: jobs, mode: .visible
      ).first)
    XCTAssertEqual(shared.computed.gross, 400)
    XCTAssertEqual(shared.taxPercentage, 20)
    let owner = try XCTUnwrap(
      PayrollEngine.computeShiftsForMonth(
        .init(
          year: 2_026, month: 2, shifts: [row], recurring: [], snapshots: snapshots,
          settings: settings, jobs: jobs)
      ).first)
    XCTAssertEqual(owner.netPay, 320)
    XCTAssertEqual(owner.calculationContext?.wageSnapshotId, "default")
  }

  func testShiftSupplementEditorPrefillsTheShiftsOwnJobRules() throws {
    let jobs = [
      TestFixtures.job(id: "sola", isDefault: true),
      TestFixtures.job(id: "tananger", isDefault: false),
    ]
    let solaRule = SupplementRule(days: [6, 7], from: "00:00", to: "23:30", rate: 30)
    let tanangerRule = SupplementRule(days: [6, 7], from: "00:00", to: "21:00", rate: 30)
    // The Schedule holds every job's snapshots, and Sola's is the newer one.
    let snapshots = [
      TestFixtures.wageSnapshot(
        id: "sola", fromDate: "2026-11-01", supplements: [solaRule], jobId: "sola"),
      TestFixtures.wageSnapshot(
        id: "tananger", fromDate: "2026-10-01", supplements: [tanangerRule], jobId: "tananger"),
      TestFixtures.wageSnapshot(id: "legacy"),
    ]
    let rows = [
      TestFixtures.shift(
        id: "tananger-shift", shiftDate: "2026-11-28", startTime: "10:00", endTime: "18:00",
        jobId: "tananger"),
      TestFixtures.shift(
        id: "unassigned-shift", shiftDate: "2026-11-29", startTime: "10:00", endTime: "18:00"),
    ]
    let computed = PayrollEngine.computeShiftsForMonth(
      .init(
        year: 2_026, month: 11, shifts: rows, recurring: [], snapshots: snapshots,
        settings: UserSettings.defaults(for: "user-1"), jobs: jobs))
    let rules = Dictionary(
      uniqueKeysWithValues: computed.map {
        ($0.id, $0.wageSnapshot(in: snapshots)?.effectiveSupplements ?? [])
      })

    XCTAssertEqual(rules["tananger-shift"], [tanangerRule])
    XCTAssertEqual(rules["unassigned-shift"], [solaRule])
  }

  func testLegacyShiftWithoutDefaultUsesFirstActiveJobScheduleAndWage() throws {
    let job = TestFixtures.job(
      id: "active", isDefault: false, payrollDay: 25, halfTaxMonth: 2,
      payPeriod: .monthly(startDay: 16, payoutMonthOffset: 0))
    let snapshots = [
      TestFixtures.wageSnapshot(hourlyWage: 100, breakEnabled: false),
      TestFixtures.wageSnapshot(
        hourlyWage: 200, taxEnabled: true, taxPercentage: 20, breakEnabled: false, jobId: job.id),
    ]
    let owner = try XCTUnwrap(
      PayrollEngine.computeShiftsForMonth(
        .init(
          year: 2_026, month: 2,
          shifts: [
            TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "10:00")
          ],
          recurring: [], snapshots: snapshots, settings: nil, jobs: [job])
      ).first)
    XCTAssertEqual(owner.grossPay, 400)
    XCTAssertEqual(owner.netPay, 360)
    XCTAssertEqual(owner.calculationContext?.scheduledPayoutDate, "2026-02-25")
  }

  func testPayloadHidingEarningsOverridesVisibleModeAndErasesPayMetadata() throws {
    let snapshot = TestFixtures.wageSnapshot(hourlyWage: 200, taxEnabled: true, taxPercentage: 20)
    let encoder = JSONEncoder()
    let decoder = JSONDecoder()
    let payload = SharingRPCPayloadInput(
      ownerId: "user-1", showEarnings: false,
      settings: try decoder.decode(SharingRPCUserSettings.self, from: Data("{}".utf8)),
      shifts: [
        try decoder.decode(
          SharingRPCShiftRow.self,
          from: encoder.encode(
            TestFixtures.shift(
              shiftDate: "2026-02-02", startTime: "08:00", endTime: "10:00")))
      ],
      recurringShifts: [],
      snapshots: [try decoder.decode(SharingRPCWageSnapshot.self, from: encoder.encode(snapshot))],
      jobs: [])
    let hidden = try XCTUnwrap(
      SharingComputeCore.computeMonthShifts(
        payload: payload, year: 2_026, month: 2, mode: .visible
      ).first)
    XCTAssertEqual(hidden.computed.paidHours, 2)
    XCTAssertEqual(hidden.computed.basePay, 0)
    XCTAssertEqual(hidden.computed.supplementPay, 0)
    XCTAssertEqual(hidden.computed.gross, 0)
    XCTAssertTrue(hidden.computed.wagePeriods.isEmpty)
    XCTAssertTrue(hidden.computed.originalWagePeriods.isEmpty)
    XCTAssertNil(hidden.customSupplements)
    XCTAssertNil(hidden.computed.preOvertimeGross)
    XCTAssertNil(hidden.calculationContext)
    XCTAssertFalse(hidden.taxEnabled)
    XCTAssertEqual(hidden.taxPercentage, 0)
    XCTAssertNil(
      SharingComputeCore.payoutTaxSettings(
        year: 2_026, month: 2, settings: payload.settings, snapshots: payload.snapshots,
        jobs: [], mode: .hidden))
  }
}

extension PayrollTotalsTests {
  func testNegativeBreakThresholdUsesDefaultInsteadOfDeductingFromShortSharedShift() throws {
    let row = TestFixtures.shift(shiftDate: "2026-02-02", startTime: "08:00", endTime: "10:00")
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200, breakEnabled: true, breakThresholdHours: -1, breakDeductionMinutes: 30)
    let shared = try XCTUnwrap(
      sharedShifts(
        row: row, settings: .defaults(for: "user-1"), snapshots: [snapshot], jobs: [],
        mode: .visible
      ).first)
    XCTAssertEqual(shared.computed.gross, 400)
    XCTAssertEqual(shared.computed.paidHours, 2)
    XCTAssertEqual(PayrollCalculator.computeShift(row, snapshot: snapshot).gross, 400)
  }
}
