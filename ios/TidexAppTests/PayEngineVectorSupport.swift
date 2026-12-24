import XCTest

@testable import Tidex

/// A scenario's rows as the app loads them: deleted rows dropped, jobs in list order.
struct PayEngineAppRows {
  let settings: UserSettings
  let jobs: [Job]
  let snapshots: [WageSnapshot]
  /// Deleted ones included. The calculator skips them itself.
  let adjustments: [PayrollAdjustment]
  let shifts: [ShiftRow]
  let recurring: [RecurringShiftRow]

  var fallbackCurrency: String { settings.currency ?? "kr" }

  init(_ scenario: PayEngineScenario) throws {
    settings = scenario.settings.toUserSettings()
    jobs = try scenario.jobs.filter { $0.deleted_at == nil }.map { row in
      let updatedAt = try XCTUnwrap(parseJobISO8601(row.updated_at))
      return LocalJob.from(serverRow: row, serverUpdatedAt: updatedAt).toJob()
    }
    snapshots = scenario.snapshots.filter { $0.deleted_at == nil }.map { $0.toWageSnapshot() }
    adjustments = scenario.adjustments.map { $0.toPayrollAdjustment() }
    shifts = scenario.shifts.filter { $0.deleted_at == nil }.map { $0.toShiftRow() }
    recurring = scenario.recurring.filter { $0.deleted_at == nil }.map { $0.toRecurringShiftRow() }
  }

  func priced(year: Int, month: Int) -> [ShiftWithComputations] {
    PayrollEngine.computeShiftsForMonth(
      .init(
        year: year, month: month, shifts: shifts, recurring: recurring, snapshots: snapshots,
        settings: settings, jobs: jobs))
  }

  func pricedMonths(_ months: [PayEngineMonthVector]) -> PayEnginePricedMonths {
    PayEnginePricedMonths(
      byMonth: Dictionary(
        uniqueKeysWithValues: months.map {
          (PayrollReadMonth(year: $0.year, month: $0.month), priced(year: $0.year, month: $0.month))
        }))
  }

  /// What PayrollAdjustmentsRepository returns for a payout month.
  func adjustments(paidIn month: (year: Int, month: Int)) -> [PayrollAdjustment] {
    let prefix = String(format: "%04d-%02d-", month.year, month.month)
    return adjustments.filter { !$0.isDeleted && $0.payout_date.hasPrefix(prefix) }
      .sorted { $0.payout_date < $1.payout_date }
  }
}

struct PayEnginePricedMonths {
  let byMonth: [PayrollReadMonth: [ShiftWithComputations]]

  func shifts(_ month: (year: Int, month: Int)) -> [ShiftWithComputations] {
    byMonth[PayrollReadMonth(year: month.year, month: month.month)] ?? []
  }

  /// The year's shifts that count, with conflicts settled month by month.
  func includedShifts(inYear year: Int) -> [ShiftWithComputations] {
    byMonth.filter { $0.key.year == year }.sorted { $0.key.month < $1.key.month }
      .flatMap { ConflictExclusion.partition(shifts: $0.value).includedShifts }
  }
}

/// The month figures StatsService.computeStats shows, put together from the same parts.
struct PayEngineStatsFigures {
  let aggregate: JobCurrencyAggregateResolution
  let totals: ShiftTotals
  let totalHours: Double
  let shiftCount: Int
  let tax: PayoutTaxSettings
  let earnedSoFar: Double?
  let percentageChange: Double?
  let homePercentageChange: Double?

  init(app: PayEngineAppRows, priced: PayEnginePricedMonths, year: Int, month: Int, now: Date) {
    let previousYM = Date.previousYearMonth(from: (year: year, month: month))
    let monthShifts = priced.shifts((year: year, month: month))
    let included = ConflictExclusion.partition(shifts: monthShifts).includedShifts
    let previousIncluded = ConflictExclusion.partition(shifts: priced.shifts(previousYM))
      .includedShifts
    let resolved = JobCurrencyAggregateResolver.resolve(
      shifts: included, jobs: app.jobs, fallbackCurrency: app.fallbackCurrency, referenceDate: now)
    let inPrimary = { (shifts: [ShiftWithComputations]) in
      JobCurrencyAggregateResolver.shifts(
        in: shifts, currency: resolved.primary.currency, jobs: app.jobs,
        fallbackCurrency: app.fallbackCurrency)
    }
    let halfTaxMonth = app.settings.half_tax_month
    let monthTotals = PayrollEngine.summarizeShiftTotals(
      shifts: inPrimary(included), halfTaxMonth: halfTaxMonth, earningsMonth: month, now: now)
    let basis =
      included.isEmpty
      ? DashboardViewModel.payrollTaxSettings(
        from: inPrimary(priced.includedShifts(inYear: year)),
        fallbackDate: Date.firstDayOfMonthDate(year: year, month: month).toISODateString(),
        snapshots: app.snapshots, jobs: app.jobs, jobId: resolved.primary.jobId)
      : PayoutTaxSettings(
        enabled: resolved.primary.hasTaxEnabled,
        percentage: inPrimary(included).first?.taxPercentage ?? monthShifts.first?.taxPercentage
          ?? 0)
    aggregate = resolved
    totals = monthTotals
    totalHours = included.reduce(0) { $0 + $1.paidHours }
    shiftCount = included.count
    tax = basis
    earnedSoFar = StatsService.earnedSoFar(
      monthTotals, afterTax: basis.enabled, plannedShiftCount: resolved.primary.plannedShiftCount)
    percentageChange = MonthlyEarningsChange.percent(
      currentShifts: inPrimary(included), previousShifts: inPrimary(previousIncluded),
      halfTaxMonth: halfTaxMonth, currentMonth: month, previousMonth: previousYM.month, now: now)
    homePercentageChange = MonthlyEarningsChange.percent(
      monthShifts: monthShifts, previousMonthShifts: priced.shifts(previousYM), jobs: app.jobs,
      fallbackCurrency: app.fallbackCurrency, halfTaxMonth: halfTaxMonth, currentMonth: month,
      previousMonth: previousYM.month, now: now)
  }
}

struct PayEngineZoneMismatch: Error, CustomStringConvertible {
  let vectors: String
  let system: String

  var description: String {
    "The vectors are priced in \(vectors) and the simulator runs in \(system). Run on a simulator in \(vectors)."
  }
}

// MARK: - Vectors

struct PayEngineVectors: Decodable {
  struct Limits: Decodable {
    let breakThresholdHours: PayLimits.Range
    let breakMinutes: PayLimits.Range
    let breakOffsetMinutes: PayLimits.Range
    let dailyOvertimeHours: PayLimits.Range
  }

  /// Where the shared engine starts a local day and its ISO week, as UTC timestamps.
  struct CalendarDay: Decodable {
    let timeZone: String
    let date: String
    let dayStart: String
    let nextDayStart: String
    let weekStart: String
    /// The week's start as seen from 23.5 hours into the day.
    let lateWeekStart: String
  }

  let timeZone: String
  let now: String
  let limits: Limits
  let calendar: [CalendarDay]
  let scenarios: [PayEngineScenario]
}

struct PayEngineScenario: Decodable {
  let name: String
  let settings: SyncUserSettingsRow
  let jobs: [SyncJobRow]
  let snapshots: [SyncWageSnapshotRow]
  let shifts: [SyncShiftRow]
  let recurring: [SyncRecurringShiftRow]
  let adjustments: [SyncPayrollAdjustmentRow]
  let months: [PayEngineMonthVector]
  let stats: [PayEngineStatsVector]
  let payoutCards: [PayEnginePayoutCardVector]
  let adjustmentTotals: [PayEngineAdjustmentTotalsVector]
}

struct PayEngineShiftVector: Decodable {
  let id: String
  let jobId: String?
  let shiftDate: String
  let startTime: String
  let endTime: String
  let recurringId: String?
  let durationHours: Double
  let paidHours: Double
  let basePay: Double
  let supplementPay: Double
  let gross: Double
  let overtimeMinutes: Double
  let preOvertimeGross: Double?
  let excluded: Bool
  let taxEnabled: Bool
  let taxPercentage: Double
  let effectiveTaxPercentage: Double
  let halfTaxApplied: Bool
  let scheduledPayoutDate: String?
  let wageSnapshotId: String?
  let taxSnapshotId: String?
  let netPay: Double
  let taxAmount: Double
  let supplementRows: [PayEngineRowVector]
  let breakRows: [PayEngineBreakRowVector]
}

/// A row of the shift details and payout sheets: one supplement over adjacent minutes.
struct PayEngineRowVector: Decodable {
  let fromMin: Double
  let toMin: Double
  let rate: Double
  let hours: Double
  let isOvertime: Bool
  let group: String
}

/// What a break took: base pay, or one supplement row.
struct PayEngineBreakRowVector: Decodable {
  let kind: String
  let hours: Double
  let amount: Double
  let row: PayEngineRowVector?
}

struct PayEngineTotalsVector: Decodable {
  let gross: Double
  let net: Double
  let supplement: Double
  let completedGross: Double
  let completedNet: Double
}

struct PayEngineMonthVector: Decodable {
  struct Aggregate: Decodable {
    let primary: JobCurrencyAggregateEntry
    let secondaryKeys: [String]
    let hasMixedCurrency: Bool
  }

  let year: Int
  let month: Int
  let shifts: [PayEngineShiftVector]
  let totals: PayEngineTotalsVector
  let aggregate: Aggregate
}

struct PayEngineTaxVector: Decodable {
  let enabled: Bool
  let percentage: Double
}

struct PayEngineStatsVector: Decodable {
  let year: Int
  let month: Int
  let primaryCurrency: String
  let primaryJobId: String
  let plannedShiftCount: Int
  let totals: PayEngineTotalsVector
  let totalHours: Double
  let shiftCount: Int
  let tax: PayEngineTaxVector
  let earnedSoFar: Double?
  let percentageChange: Double?
  let homePercentageChange: Double?
}

struct PayEngineSelectionVector: Decodable {
  struct Window: Decodable {
    let start: String
    let end: String
    let payoutDate: String
  }

  let payoutYear: Int
  let payoutMonth: Int
  let payoutDate: String
  let jobIds: [String]
  let windows: [String: Window]
}

struct PayEngineBreakdownVector: Decodable {
  let jobId: String
  let gross: Double
  let net: Double?
  let tax: Double?
  let taxEnabled: Bool
  let adjustmentIds: [String]
  let earningsPeriodStart: String
  let earningsPeriodEnd: String
  let payoutTax: PayEngineTaxVector
}

struct PayEngineVariantVector: Decodable {
  let id: String
  let jobName: String?
  let currency: String
  let payoutDate: String
  let gross: Double
  let net: Double?
  let tax: Double?
  let taxEnabled: Bool
  let hasPayrollAdjustments: Bool
  let breakdowns: [PayEngineBreakdownVector]
}

struct PayEnginePayoutCardVector: Decodable {
  let displayYear: Int
  let displayMonth: Int
  let sortedJobIds: [String]
  let selections: [PayEngineSelectionVector]
  let previousPassedSelections: [PayEngineSelectionVector]
  let previousPayoutStartDate: String?
  let variants: [PayEngineVariantVector]
  let previousVariants: [PayEngineVariantVector]
}

struct PayEngineAdjustmentTotalsVector: Decodable {
  struct Totals: Decodable {
    let gross: Double
    let net: Double
    let taxEnabled: Bool
  }

  let tax: PayEngineTaxVector
  let halfTaxMonth: Int?
  let payoutMonth: Int
  let totals: Totals
}
