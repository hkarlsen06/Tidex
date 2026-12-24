import XCTest

@testable import Tidex

/// The server and the web app price pay with a TypeScript port of the app's pay code
/// (backend/convex/lib/shared/payroll). backend/scripts/pay-engine-vectors.ts writes synced rows
/// with what the port computes from them, and this test runs the app's own pay code on the same
/// rows. The app is the reference, so a mismatch is a bug in the port.
final class PayEngineVectorTests: XCTestCase {
  private static let accuracy = 0.005

  private var savedTimeZone: TimeZone?

  override func setUp() {
    super.setUp()
    savedTimeZone = NSTimeZone.default
    // Calendar.current follows the default zone. The checks in loadVectors cover the rest.
    NSTimeZone.default = TimeZone(identifier: "Europe/Oslo") ?? .current
  }

  override func tearDown() {
    if let savedTimeZone {
      NSTimeZone.default = savedTimeZone
    }
    super.tearDown()
  }

  /// The pay editors on iOS offer the same ranges as the web editors and the MCP server.
  func testEditorLimitsMatchTheSharedOnes() throws {
    let limits = try loadVectors().limits
    XCTAssertEqual(PayLimits.breakThresholdHours, limits.breakThresholdHours)
    XCTAssertEqual(PayLimits.breakMinutes, limits.breakMinutes)
    XCTAssertEqual(PayLimits.breakOffsetMinutes, limits.breakOffsetMinutes)
    XCTAssertEqual(PayLimits.dailyOvertimeHours, limits.dailyOvertimeHours)
  }

  /// Overtime counts hours per local day and ISO week. The rows are days whose midnight the
  /// clocks skip or repeat, and Greenland's week after its spring change, in zones a test can't
  /// move the pay code to. So this checks the calendar the pay code counts on.
  func testLocalDaysAndWeeksStartWhereTheSharedEngineStartsThem() throws {
    let instants = ISO8601DateFormatter()
    instants.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    for row in try loadVectors().calendar {
      let label = "\(row.timeZone) \(row.date)"
      let zone = try XCTUnwrap(TimeZone(identifier: row.timeZone), label)
      // SharingComputeCore reads a shift's date with a formatter like this one.
      let dates = DateFormatter()
      dates.dateFormat = "yyyy-MM-dd"
      dates.calendar = Calendar(identifier: .gregorian)
      dates.locale = Locale(identifier: "en_US_POSIX")
      dates.timeZone = zone
      let date = try XCTUnwrap(dates.date(from: row.date), label)
      let calendar = PayrollDayCalendar(timeZone: zone)
      XCTAssertEqual(calendar.dayStart(for: date), instants.date(from: row.dayStart), label)
      XCTAssertEqual(
        calendar.dayStart(for: date, addingDays: 1), instants.date(from: row.nextDayStart), label)
      let dayStart = calendar.dayStart(for: date)
      XCTAssertEqual(
        calendar.isoWeekStart(for: dayStart), instants.date(from: row.weekStart), label)
      XCTAssertEqual(
        calendar.isoWeekStart(for: dayStart.addingTimeInterval(23.5 * 3_600)),
        instants.date(from: row.lateWeekStart), label)
    }
  }

  func testShiftsArePricedAsTheSharedEngineDoes() throws {
    for scenario in try loadVectors().scenarios {
      let app = try PayEngineAppRows(scenario)
      for month in scenario.months {
        let label = "\(scenario.name) \(month.year)-\(month.month)"
        let computed = app.priced(year: month.year, month: month.month)
        XCTAssertEqual(computed.map(\.id), month.shifts.map(\.id), label)
        let excluded = ConflictExclusion.buildExcludedShiftIds(shifts: computed)
        for (actual, expected) in zip(computed, month.shifts) {
          assertShift(
            actual, expected, excluded: excluded.contains(actual.id), "\(label) \(expected.id)")
        }
      }
    }
  }

  func testMonthTotalsAndCurrencyBucketsMatch() throws {
    let vectors = try loadVectors()
    let now = try referenceDate(vectors)
    for scenario in vectors.scenarios {
      let app = try PayEngineAppRows(scenario)
      for month in scenario.months {
        let label = "\(scenario.name) \(month.year)-\(month.month)"
        let computed = app.priced(year: month.year, month: month.month)
        let totals = PayrollEngine.summarizeShiftTotals(
          shifts: computed, halfTaxMonth: app.settings.half_tax_month, earningsMonth: month.month,
          now: now)
        assertTotals(totals, month.totals, label)
        let aggregate = JobCurrencyAggregateResolver.resolve(
          shifts: computed, jobs: app.jobs, fallbackCurrency: app.fallbackCurrency,
          referenceDate: now)
        assertEntry(aggregate.primary, month.aggregate.primary, label)
        XCTAssertEqual(aggregate.secondary.map(\.key), month.aggregate.secondaryKeys, label)
        XCTAssertEqual(aggregate.hasMixedCurrency, month.aggregate.hasMixedCurrency, label)
      }
    }
  }

  func testStatsFiguresMatch() throws {
    let vectors = try loadVectors()
    let now = try referenceDate(vectors)
    for scenario in vectors.scenarios where !scenario.stats.isEmpty {
      let app = try PayEngineAppRows(scenario)
      let priced = app.pricedMonths(scenario.months)
      for expected in scenario.stats {
        let label = "\(scenario.name) stats \(expected.year)-\(expected.month)"
        let figures = PayEngineStatsFigures(
          app: app, priced: priced, year: expected.year, month: expected.month, now: now)
        XCTAssertEqual(figures.aggregate.primary.currency, expected.primaryCurrency, label)
        XCTAssertEqual(figures.aggregate.primary.jobId, expected.primaryJobId, label)
        XCTAssertEqual(
          figures.aggregate.primary.plannedShiftCount, expected.plannedShiftCount, label)
        assertTotals(figures.totals, expected.totals, label)
        assertMoney(figures.totalHours, expected.totalHours, "\(label) hours")
        XCTAssertEqual(figures.shiftCount, expected.shiftCount, label)
        XCTAssertEqual(figures.tax.enabled, expected.tax.enabled, label)
        assertMoney(figures.tax.percentage, expected.tax.percentage, "\(label) tax")
        assertOptionalMoney(figures.earnedSoFar, expected.earnedSoFar, "\(label) earned so far")
        assertOptionalMoney(figures.percentageChange, expected.percentageChange, "\(label) change")
        assertOptionalMoney(
          figures.homePercentageChange, expected.homePercentageChange, "\(label) Home change")
      }
    }
  }

  func testPayoutCardsMatch() throws {
    let vectors = try loadVectors()
    let now = try referenceDate(vectors)
    for scenario in vectors.scenarios where !scenario.payoutCards.isEmpty {
      let app = try PayEngineAppRows(scenario)
      let priced = app.pricedMonths(scenario.months)
      for card in scenario.payoutCards {
        let label = "\(scenario.name) card \(card.displayYear)-\(card.displayMonth)"
        assertPayoutCard(card, app: app, priced: priced, now: now, label)
      }
    }
  }

  func testAdjustmentTotalsMatch() throws {
    for scenario in try loadVectors().scenarios {
      let app = try PayEngineAppRows(scenario)
      for expected in scenario.adjustmentTotals {
        let label =
          "\(scenario.name) adjustments \(expected.tax.percentage)% paid in \(expected.payoutMonth)"
        let totals = PayrollAdjustmentCalculator.totals(
          adjustments: app.adjustments,
          taxSettings: { _ in
            PayoutTaxSettings(enabled: expected.tax.enabled, percentage: expected.tax.percentage)
          },
          halfTaxMonth: expected.halfTaxMonth,
          payoutMonth: expected.payoutMonth,
          jobs: app.jobs)
        assertMoney(totals.gross, expected.totals.gross, "\(label) gross")
        assertMoney(totals.net, expected.totals.net, "\(label) net")
        XCTAssertEqual(totals.taxEnabled, expected.totals.taxEnabled, label)
      }
    }
  }
}

extension PayEngineVectorTests {
  // MARK: - Payout card

  fileprivate func assertPayoutCard(
    _ card: PayEnginePayoutCardVector, app: PayEngineAppRows, priced: PayEnginePricedMonths,
    now: Date, _ label: String
  ) {
    let displayYM = (year: card.displayYear, month: card.displayMonth)
    let payrollDay = app.settings.effectivePayrollDay
    let jobs = DashboardViewModel.sortedPayrollSelectionJobs(
      app.jobs, displayYM: displayYM, fallbackPayrollDay: payrollDay)
    XCTAssertEqual(jobs.map(\.id), card.sortedJobIds, label)
    let current = now.yearMonth()
    let isCurrent = current.year == displayYM.year && current.month == displayYM.month
    let selections = DashboardPayrollSelector.selections(
      displayYM: displayYM, jobs: jobs, fallbackPayrollDay: payrollDay,
      isViewingCurrentMonth: isCurrent, now: now)
    assertSelections(selections, card.selections, label)
    let passed = DashboardPayrollSelector.previousPassedSelections(
      displayYM: displayYM, jobs: jobs, fallbackPayrollDay: payrollDay, now: now)
    assertSelections(passed, card.previousPassedSelections, "\(label) passed")
    let progressStart = selections.first.flatMap {
      DashboardPayrollSelector.previousPayoutStartDate(
        for: $0, jobs: jobs, fallbackPayrollDay: payrollDay)
    }
    XCTAssertEqual(progressStart?.toISODateString(), card.previousPayoutStartDate, label)

    let snapshot = DashboardViewModel.buildPayrollCardSnapshot(
      cardInput(app: app, priced: priced, displayYM: displayYM, isCurrent: isCurrent, now: now))
    if card.variants.isEmpty {
      // The shared engine returns nothing where Home falls back to last month's totals.
      XCTAssertEqual(snapshot.variants.map(\.id), ["default"], label)
    } else {
      assertVariants(snapshot.variants, card.variants, label)
    }
    assertVariants(snapshot.previousPayoutVariants, card.previousVariants, "\(label) previous")
  }

  /// Home's input: the months of shifts it loads, and adjustments for the months it loads. Those are the
  /// displayed month and, for the current month, the months it searches for the next payout.
  fileprivate func cardInput(
    app: PayEngineAppRows, priced: PayEnginePricedMonths, displayYM: (year: Int, month: Int),
    isCurrent: Bool,
    now: Date
  ) -> DashboardViewModel.PayrollCardVariantBuildInput {
    let previous = Date.previousYearMonth(from: displayYM)
    var payoutMonths = [displayYM]
    if isCurrent {
      for _ in 0..<DashboardPayrollSelector.monthsSearchedForNextPayout {
        payoutMonths.append(Date.nextYearMonth(from: payoutMonths[payoutMonths.count - 1]))
      }
    }
    let adjustmentsByMonth = Dictionary(
      uniqueKeysWithValues: payoutMonths.map {
        (PayrollReadMonth(year: $0.year, month: $0.month), app.adjustments(paidIn: $0))
      })
    return .init(
      displayedMonthShifts: priced.shifts(displayYM), previousMonthShifts: priced.shifts(previous),
      earlierMonthShifts: priced.shifts(Date.previousYearMonth(from: previous)),
      laterMonthShifts: DashboardPayrollSelector.laterMonths(after: displayYM, now: now)
        .map(priced.shifts),
      payrollAdjustmentsByPayoutMonth: adjustmentsByMonth,
      previousPayrollAdjustments: app.adjustments(paidIn: displayYM), snapshots: app.snapshots,
      settings: app.settings, jobs: app.jobs, displayYM: displayYM,
      fallbackCurrency: app.fallbackCurrency,
      fallbackPayrollDate: now, fallbackPreviousGross: 0, fallbackPreviousNet: nil,
      fallbackPreviousTax: nil,
      fallbackPreviousTaxEnabled: false, fallbackPreviousHasPayrollAdjustments: false, now: now)
  }

  fileprivate func assertSelections(
    _ actual: [DashboardPayrollSelection], _ expected: [PayEngineSelectionVector], _ label: String
  ) {
    XCTAssertEqual(
      actual.map { $0.payoutDate.toISODateString() }, expected.map(\.payoutDate), label)
    for (selection, vector) in zip(actual, expected) {
      XCTAssertEqual(selection.payoutYear, vector.payoutYear, label)
      XCTAssertEqual(selection.payoutMonth, vector.payoutMonth, label)
      XCTAssertEqual(selection.jobIds, vector.jobIds, label)
      XCTAssertEqual(
        selection.windowsByJobId.mapValues { [$0.start, $0.end, $0.payoutDate] },
        vector.windows.mapValues { [$0.start, $0.end, $0.payoutDate] }, label)
    }
  }

  fileprivate func assertVariants(
    _ actual: [PayrollCardVariant], _ expected: [PayEngineVariantVector], _ label: String
  ) {
    XCTAssertEqual(actual.count, expected.count, label)
    for (variant, vector) in zip(actual, expected) {
      if vector.id.hasPrefix("payout-") {
        // The app names a combined payout by its epoch seconds, the port by its date.
        XCTAssertTrue(variant.id.hasPrefix("payout-"), label)
      } else {
        XCTAssertEqual(variant.id, vector.id, label)
      }
      XCTAssertEqual(variant.usesDefaultTitle, vector.jobName == nil, label)
      XCTAssertEqual(variant.usesDefaultTitle ? nil : variant.title, vector.jobName, label)
      XCTAssertEqual(variant.currency, vector.currency, label)
      XCTAssertEqual(variant.payoutDate.toISODateString(), vector.payoutDate, label)
      assertMoney(variant.gross, vector.gross, "\(label) gross")
      assertOptionalMoney(variant.net, vector.net, "\(label) net")
      assertOptionalMoney(variant.tax, vector.tax, "\(label) tax")
      XCTAssertEqual(variant.taxEnabled, vector.taxEnabled, label)
      XCTAssertEqual(variant.hasPayrollAdjustments, vector.hasPayrollAdjustments, label)
      XCTAssertEqual(variant.jobBreakdowns.map(\.id), vector.breakdowns.map(\.jobId), label)
      for (breakdown, expected) in zip(variant.jobBreakdowns, vector.breakdowns) {
        assertBreakdown(breakdown, expected, "\(label) \(expected.jobId)")
      }
    }
  }

  fileprivate func assertBreakdown(
    _ actual: PayrollCardJobBreakdown, _ expected: PayEngineBreakdownVector, _ label: String
  ) {
    assertMoney(actual.gross, expected.gross, "\(label) gross")
    assertOptionalMoney(actual.net, expected.net, "\(label) net")
    assertOptionalMoney(actual.tax, expected.tax, "\(label) tax")
    XCTAssertEqual(actual.taxEnabled, expected.taxEnabled, label)
    XCTAssertEqual(actual.adjustments.map(\.id), expected.adjustmentIds, label)
    XCTAssertEqual(
      actual.earningsPeriodStart?.toISODateString(), expected.earningsPeriodStart, label)
    XCTAssertEqual(actual.earningsPeriodEnd?.toISODateString(), expected.earningsPeriodEnd, label)
    XCTAssertEqual(actual.payoutTaxSettings?.enabled, expected.payoutTax.enabled, label)
    assertOptionalMoney(
      actual.payoutTaxSettings?.percentage, expected.payoutTax.percentage, "\(label) payout tax")
  }

  // MARK: - Shifts and totals

  fileprivate func assertShift(
    _ actual: ShiftWithComputations, _ expected: PayEngineShiftVector, excluded: Bool,
    _ label: String
  ) {
    XCTAssertEqual(actual.shift.job_id, expected.jobId, label)
    XCTAssertEqual(
      [actual.shiftDate, actual.startTime, actual.endTime],
      [expected.shiftDate, expected.startTime, expected.endTime],
      label)
    XCTAssertEqual(actual.shift.recurring_id, expected.recurringId, label)
    assertMoney(actual.computed.durationHours, expected.durationHours, "\(label) duration")
    assertMoney(actual.computed.paidHours, expected.paidHours, "\(label) paid hours")
    assertMoney(actual.computed.basePay, expected.basePay, "\(label) base pay")
    assertMoney(actual.computed.supplementPay, expected.supplementPay, "\(label) supplements")
    assertMoney(actual.computed.gross, expected.gross, "\(label) gross")
    assertMoney(actual.computed.overtimeMinutes, expected.overtimeMinutes, "\(label) overtime")
    assertOptionalMoney(
      actual.computed.preOvertimeGross, expected.preOvertimeGross, "\(label) before overtime")
    XCTAssertEqual(excluded, expected.excluded, "\(label) conflict")
    XCTAssertEqual(actual.taxEnabled, expected.taxEnabled, label)
    assertMoney(actual.taxPercentage, expected.taxPercentage, "\(label) saved tax")
    assertMoney(actual.effectiveTaxPercentage, expected.effectiveTaxPercentage, "\(label) tax")
    let context = actual.calculationContext
    XCTAssertEqual(context?.halfTaxApplied ?? false, expected.halfTaxApplied, label)
    XCTAssertEqual(context?.scheduledPayoutDate, expected.scheduledPayoutDate, label)
    XCTAssertEqual(context?.wageSnapshotId, expected.wageSnapshotId, label)
    XCTAssertEqual(context?.taxSnapshotId, expected.taxSnapshotId, label)
    assertMoney(actual.netPay, expected.netPay, "\(label) net")
    assertMoney(actual.taxAmount, expected.taxAmount, "\(label) tax amount")
    assertDisplayRows(actual, expected, label)
  }

  /// The sheets list each supplement on its own row, and each part of a break deduction.
  fileprivate func assertDisplayRows(
    _ actual: ShiftWithComputations, _ expected: PayEngineShiftVector, _ label: String
  ) {
    let computed = actual.computed
    let deducted = computed.breakAudit.deductedHours > 0
    let rows = SupplementSegment.grouped(
      from: deducted ? computed.preBreakWagePeriods : computed.classifiedWagePeriods)
    XCTAssertEqual(rows.count, expected.supplementRows.count, "\(label) supplement rows")
    for (row, expectedRow) in zip(rows, expected.supplementRows) {
      assertRow(row, expectedRow, "\(label) supplement row")
    }

    let parts =
      deducted
      ? BreakDeductionBreakdown.make(for: computed)?.parts ?? [] : []
    XCTAssertEqual(parts.count, expected.breakRows.count, "\(label) break rows")
    for (part, expectedPart) in zip(parts, expected.breakRows) {
      XCTAssertEqual(part.kind == .base ? "base" : "supplement", expectedPart.kind, label)
      assertMoney(part.hours, expectedPart.hours, "\(label) break hours")
      assertMoney(part.amount, expectedPart.amount, "\(label) break amount")
      XCTAssertEqual(part.supplementSegment == nil, expectedPart.row == nil, "\(label) break row")
      if let segment = part.supplementSegment, let expectedRow = expectedPart.row {
        assertRow(segment, expectedRow, "\(label) break row")
      }
    }
  }

  fileprivate func assertRow(
    _ row: SupplementSegment, _ expected: PayEngineRowVector, _ label: String
  ) {
    assertMoney(row.fromMin, expected.fromMin, "\(label) start")
    assertMoney(row.toMin, expected.toMin, "\(label) end")
    assertMoney(row.rate, expected.rate, "\(label) rate")
    assertMoney(row.actualHours, expected.hours, "\(label) hours")
    XCTAssertEqual(row.isOvertime, expected.isOvertime, "\(label) overtime")
    XCTAssertEqual(row.group, expected.group, "\(label) group")
  }

  fileprivate func assertTotals(
    _ actual: ShiftTotals, _ expected: PayEngineTotalsVector, _ label: String
  ) {
    assertMoney(actual.gross, expected.gross, "\(label) gross")
    assertMoney(actual.net, expected.net, "\(label) net")
    assertMoney(actual.supplement, expected.supplement, "\(label) supplements")
    assertMoney(actual.completedGross, expected.completedGross, "\(label) completed gross")
    assertMoney(actual.completedNet, expected.completedNet, "\(label) completed net")
  }

  fileprivate func assertEntry(
    _ actual: JobCurrencyAggregateEntry, _ expected: JobCurrencyAggregateEntry, _ label: String
  ) {
    XCTAssertEqual(
      [actual.key, actual.jobId, actual.jobName, actual.currency],
      [expected.key, expected.jobId, expected.jobName, expected.currency], label)
    assertMoney(actual.grossAmount, expected.grossAmount, "\(label) bucket gross")
    assertMoney(actual.netAmount, expected.netAmount, "\(label) bucket net")
    assertMoney(actual.displayAmount, expected.displayAmount, "\(label) bucket shown")
    XCTAssertEqual(
      [actual.shiftCount, actual.completedShiftCount, actual.plannedShiftCount],
      [expected.shiftCount, expected.completedShiftCount, expected.plannedShiftCount], label)
    XCTAssertEqual(actual.hasTaxEnabled, expected.hasTaxEnabled, label)
  }

  fileprivate func assertMoney(
    _ actual: Double, _ expected: Double, _ label: String, line: UInt = #line
  ) {
    XCTAssertEqual(actual, expected, accuracy: Self.accuracy, label, line: line)
  }

  fileprivate func assertOptionalMoney(
    _ actual: Double?, _ expected: Double?, _ label: String, line: UInt = #line
  ) {
    guard let actual, let expected else {
      XCTAssertEqual(actual, expected, label, line: line)
      return
    }
    XCTAssertEqual(actual, expected, accuracy: Self.accuracy, label, line: line)
  }

  // MARK: - Loading

  fileprivate func loadVectors() throws -> PayEngineVectors {
    let url = try XCTUnwrap(
      Bundle(for: Self.self).url(forResource: "PayEngineVectors", withExtension: "json"),
      "PayEngineVectors.json is missing from the test bundle")
    let vectors = try JSONDecoder().decode(PayEngineVectors.self, from: Data(contentsOf: url))
    // Date.localTimeZone and SharingComputeCore read the system zone, which a test cannot move.
    guard vectors.timeZone == TimeZone.current.identifier else {
      throw PayEngineZoneMismatch(vectors: vectors.timeZone, system: TimeZone.current.identifier)
    }
    return vectors
  }

  fileprivate func referenceDate(_ vectors: PayEngineVectors) throws -> Date {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return try XCTUnwrap(formatter.date(from: vectors.now))
  }
}
