import Foundation

enum WageSnapshotDateError: Error, LocalizedError, Equatable {
  case baselineMustRemainUndated
  case dateConflict

  var errorDescription: String? {
    switch self {
    case .baselineMustRemainUndated:
      return String(localized: .settingsPayEditorBaselineHelp)
    case .dateConflict:
      return String(localized: .settingsPayErrorDateConflict)
    }
  }
}

// MARK: - Wage Snapshot

struct OvertimeRule: Codable, Equatable {
  let days: [Int]
  let appliesOnHolidays: Bool
  let from: String
  let to: String
  let percent: Double
  var dates: [String]?
  var excludedDates: [String]?
}

struct OvertimeConfig: Codable, Equatable {
  static let defaultWeeklyThresholdHours: Double = 40
  private static let allDays = Set(1...7)

  let enabled: Bool
  let weeklyThresholdHours: Double
  /// Hours in one calendar day, per job, after which the rest of the day is overtime.
  let dailyThresholdHours: Double?
  /// The first day (YYYY-MM-DD) the daily threshold counts. Nil means every day.
  let dailyThresholdFrom: String?
  let retainSupplements: Bool
  let premiumBaseMultiplier: Double?
  let baseRate: Double?
  let retainedSupplements: [SupplementRule]?
  let rules: [OvertimeRule]
  /// On an agreement entry, whether these are the agreement's own settings (true) or the user's
  /// (false). Nil on custom pay and on entries saved before the marker. Pay ignores it.
  let followsAgreement: Bool?

  init(
    enabled: Bool = false,
    weeklyThresholdHours: Double = Self.defaultWeeklyThresholdHours,
    dailyThresholdHours: Double? = nil,
    dailyThresholdFrom: String? = nil,
    rules: [OvertimeRule] = [],
    retainSupplements: Bool = false,
    premiumBaseMultiplier: Double? = nil,
    baseRate: Double? = nil,
    retainedSupplements: [SupplementRule]? = nil,
    followsAgreement: Bool? = nil
  ) {
    self.enabled = enabled
    self.weeklyThresholdHours = weeklyThresholdHours
    self.dailyThresholdHours = dailyThresholdHours
    self.dailyThresholdFrom = dailyThresholdFrom
    self.rules = rules
    self.retainSupplements = retainSupplements
    self.premiumBaseMultiplier = premiumBaseMultiplier
    self.baseRate = baseRate
    self.retainedSupplements = retainedSupplements
    self.followsAgreement = followsAgreement
  }

  func markingAgreement(_ follows: Bool?) -> OvertimeConfig {
    OvertimeConfig(
      enabled: enabled, weeklyThresholdHours: weeklyThresholdHours,
      dailyThresholdHours: dailyThresholdHours, dailyThresholdFrom: dailyThresholdFrom,
      rules: rules,
      retainSupplements: retainSupplements, premiumBaseMultiplier: premiumBaseMultiplier,
      baseRate: baseRate, retainedSupplements: retainedSupplements, followsAgreement: follows)
  }

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    enabled = try values.decode(Bool.self, forKey: .enabled)
    weeklyThresholdHours = try values.decode(Double.self, forKey: .weeklyThresholdHours)
    dailyThresholdHours = try values.decodeIfPresent(Double.self, forKey: .dailyThresholdHours)
    dailyThresholdFrom = try values.decodeIfPresent(String.self, forKey: .dailyThresholdFrom)
    rules = try values.decode([OvertimeRule].self, forKey: .rules)
    retainSupplements = try values.decodeIfPresent(Bool.self, forKey: .retainSupplements) ?? false
    premiumBaseMultiplier = try values.decodeIfPresent(Double.self, forKey: .premiumBaseMultiplier)
    baseRate = try values.decodeIfPresent(Double.self, forKey: .baseRate)
    retainedSupplements = try values.decodeIfPresent(
      [SupplementRule].self, forKey: .retainedSupplements)
    followsAgreement = try values.decodeIfPresent(Bool.self, forKey: .followsAgreement)
  }

  static let disabled = OvertimeConfig()

  static let seededDefaults = OvertimeConfig(
    enabled: true,
    weeklyThresholdHours: Self.defaultWeeklyThresholdHours,
    rules: [
      OvertimeRule(
        days: [1, 2, 3, 4, 5, 6],
        appliesOnHolidays: false,
        from: "00:00",
        to: "21:00",
        percent: 50
      ),
      OvertimeRule(
        days: [1, 2, 3, 4, 5, 6],
        appliesOnHolidays: false,
        from: "21:00",
        to: "24:00",
        percent: 100
      ),
      OvertimeRule(
        days: [7],
        appliesOnHolidays: true,
        from: "00:00",
        to: "24:00",
        percent: 100
      ),
      OvertimeRule(
        days: [1, 2, 3, 4, 5, 6, 7],
        appliesOnHolidays: true,
        from: "00:00",
        to: "24:00",
        percent: 100
      ),
    ]
  )

  var runtimeEnabledConfig: OvertimeConfig? {
    guard enabled else { return nil }
    guard weeklyThresholdHours.isFinite, weeklyThresholdHours > 0 else { return nil }
    if let dailyThresholdHours, !PayLimits.isValidDailyThreshold(dailyThresholdHours) { return nil }
    if let dailyThresholdFrom, !PayLimits.isValidDailyThresholdFrom(dailyThresholdFrom) {
      return nil
    }
    if let premiumBaseMultiplier {
      guard premiumBaseMultiplier.isFinite, premiumBaseMultiplier > 0 else { return nil }
    }
    if let baseRate { guard baseRate.isFinite, baseRate > 0 else { return nil } }
    guard rules.allSatisfy(Self.isValidRule) else { return nil }
    guard Self.rulesCoverFullDay(rules, holiday: false) else { return nil }
    guard Self.rulesCoverFullDay(rules, holiday: true) else { return nil }
    return self
  }

  /// The editor offers 1 to 24 hours a day. The engines read anything above 0, so an older
  /// entry outside the editor's range still pays, but can't be saved again until it is fixed.
  var isValidForEditing: Bool {
    guard enabled else { return true }
    if let dailyThresholdHours, !PayLimits.dailyOvertimeHours.closed.contains(dailyThresholdHours) {
      return false
    }
    return runtimeEnabledConfig != nil
  }

  static func timeToMinutes(_ value: String) -> Int? {
    let parts = value.split(separator: ":", omittingEmptySubsequences: false)
    guard parts.count == 2,
      let hours = Int(parts[0]),
      let minutes = Int(parts[1]),
      minutes >= 0,
      minutes < 60,
      hours >= 0,
      hours <= 24,
      hours < 24 || minutes == 0
    else {
      return nil
    }
    return hours * 60 + minutes
  }

  static func isValidRule(_ rule: OvertimeRule) -> Bool {
    guard !rule.days.isEmpty,
      Set(rule.days).isSubset(of: allDays),
      rule.percent.isFinite,
      rule.percent > 0,
      let from = timeToMinutes(rule.from),
      let to = timeToMinutes(rule.to)
    else {
      return false
    }
    return from < to && to <= 24 * 60
  }

  private static func isHolidayOnlyRule(_ rule: OvertimeRule) -> Bool {
    rule.appliesOnHolidays && Set(rule.days) == allDays
  }

  private static func rulesCoverFullDay(_ rules: [OvertimeRule], holiday: Bool) -> Bool {
    for day in 1...7 {
      let intervals = rules.compactMap { rule -> (Int, Int)? in
        guard rule.dates == nil, rule.days.contains(day) else { return nil }
        if holiday {
          guard rule.appliesOnHolidays else { return nil }
        } else if isHolidayOnlyRule(rule) {
          return nil
        }
        guard let from = timeToMinutes(rule.from), let to = timeToMinutes(rule.to) else {
          return nil
        }
        return (from, to)
      }
      guard intervalsCoverFullDay(intervals) else {
        return false
      }
    }
    return true
  }

  private static func intervalsCoverFullDay(_ intervals: [(Int, Int)]) -> Bool {
    var coveredUntil = 0
    for interval in intervals.sorted(by: { $0.0 < $1.0 }) {
      guard interval.0 <= coveredUntil else {
        return false
      }
      coveredUntil = max(coveredUntil, interval.1)
      if coveredUntil >= 24 * 60 {
        return true
      }
    }
    return false
  }
}

// swiftlint:disable identifier_name
/// Wage snapshot from the wage_snapshots table
/// Represents a point-in-time capture of wage, supplement, tax, and break settings
///
/// Note: from_date can be nil for the baseline snapshot, which serves as
/// the fallback for all shifts that don't match any dated snapshot
struct WageSnapshot: Codable, Identifiable, Equatable {
  let id: String
  let user_id: String
  /// Job that owns this snapshot (nullable during rollout compatibility)
  var job_id: String?  // swiftlint:disable:this explicit_acl
  /// ISO date (YYYY-MM-DD) or nil for baseline snapshot
  let from_date: String?
  /// Hourly wage in NOK
  let hourly_wage: Double
  /// nil = custom wage, 1-9 = tariff level
  let wage_level: Int?
  /// The tariff type ID (e.g., "hk_retail") or nil for custom wage
  let tariff_type_id: String?
  /// Supplement rules for this snapshot (stored as JSONB object with "rules" key)
  /// This is NOT NULL in the database - always contains { rules: [...] }
  let supplements: SupplementRulesSnapshot
  /// Overtime rules for this historical wage snapshot.
  let overtime: OvertimeConfig

  // Tax settings (per-snapshot) - nullable in DB
  let tax_enabled: Bool?
  let tax_percentage: Double?

  // Break deduction settings (per-snapshot) - nullable in DB
  let break_enabled: Bool?
  let break_method: String?
  let break_threshold_hours: Double?
  let break_deduction_minutes: Int?
  /// For a `fixed_offset` break, minutes after the shift starts when the break begins.
  let break_offset_minutes: Int?
  /// On an agreement, how much the hourly wage differs from the table rate of its level. Negative
  /// below the table, nil at the table rate or on custom pay. Pay reads only `hourly_wage`.
  let wage_addition: Double?

  let created_at: String?

  init(
    id: String,
    user_id userId: String,
    job_id jobId: String? = nil,
    from_date fromDate: String?,
    hourly_wage hourlyWage: Double,
    wage_level wageLevel: Int?,
    tariff_type_id tariffTypeId: String?,
    supplements: SupplementRulesSnapshot,
    overtime: OvertimeConfig = .disabled,
    tax_enabled taxEnabled: Bool?,
    tax_percentage taxPercentage: Double?,
    break_enabled breakEnabled: Bool?,
    break_method breakMethod: String?,
    break_threshold_hours breakThresholdHours: Double?,
    break_deduction_minutes breakDeductionMinutes: Int?,
    break_offset_minutes breakOffsetMinutes: Int? = nil,
    wage_addition wageAddition: Double? = nil,
    created_at createdAt: String?
  ) {
    self.id = id
    self.user_id = userId
    self.job_id = jobId
    self.from_date = fromDate
    self.hourly_wage = hourlyWage
    self.wage_level = wageLevel
    self.tariff_type_id = tariffTypeId
    self.supplements = supplements
    self.overtime = overtime
    self.tax_enabled = taxEnabled
    self.tax_percentage = taxPercentage
    self.break_enabled = breakEnabled
    self.break_method = breakMethod
    self.break_threshold_hours = breakThresholdHours
    self.break_deduction_minutes = breakDeductionMinutes
    self.break_offset_minutes = breakOffsetMinutes
    self.wage_addition = wageAddition
    self.created_at = createdAt
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    id = try container.decode(String.self, forKey: .id)
    user_id = try container.decode(String.self, forKey: .user_id)
    job_id = try container.decodeIfPresent(String.self, forKey: .job_id)
    from_date = try container.decodeIfPresent(String.self, forKey: .from_date)
    hourly_wage = try container.decode(Double.self, forKey: .hourly_wage)
    wage_level = try container.decodeIfPresent(Int.self, forKey: .wage_level)
    tariff_type_id = try container.decodeIfPresent(String.self, forKey: .tariff_type_id)
    supplements = try container.decode(SupplementRulesSnapshot.self, forKey: .supplements)
    overtime =
      (try? container.decodeIfPresent(OvertimeConfig.self, forKey: .overtime)) ?? .disabled
    tax_enabled = try container.decodeIfPresent(Bool.self, forKey: .tax_enabled)
    tax_percentage = try container.decodeIfPresent(Double.self, forKey: .tax_percentage)
    break_enabled = try container.decodeIfPresent(Bool.self, forKey: .break_enabled)
    break_method = try container.decodeIfPresent(String.self, forKey: .break_method)
    break_threshold_hours = try container.decodeIfPresent(
      Double.self, forKey: .break_threshold_hours)
    break_deduction_minutes = try container.decodeIfPresent(
      Int.self, forKey: .break_deduction_minutes)
    break_offset_minutes = try container.decodeIfPresent(Int.self, forKey: .break_offset_minutes)
    wage_addition = try container.decodeIfPresent(Double.self, forKey: .wage_addition)
    created_at = try container.decodeIfPresent(String.self, forKey: .created_at)
  }

  var effectiveTaxEnabled: Bool {
    tax_enabled ?? false
  }

  var effectiveTaxPercentage: Double {
    tax_percentage ?? 0
  }

  var effectiveSupplements: [SupplementRule] {
    supplements.rules
  }

  var breakMethod: BreakMethod {
    guard let method = break_method else { return .proportional }
    return BreakMethod(rawValue: method) ?? .proportional
  }

  var effectiveBreakEnabled: Bool {
    break_enabled ?? true
  }

  var effectiveBreakThresholdHours: Double {
    break_threshold_hours ?? 5.5
  }

  var effectiveBreakDeductionMinutes: Int {
    break_deduction_minutes ?? 30
  }

  var isBaseline: Bool {
    from_date == nil
  }
}
// swiftlint:enable identifier_name

// MARK: - Payout Tax Settings

/// Tax settings for payout calculations
/// Used for calculating after-tax monthly totals
struct PayoutTaxSettings: Equatable {
  let enabled: Bool
  let percentage: Double

  init(enabled: Bool, percentage: Double) {
    self.enabled = enabled
    self.percentage = percentage
  }

  /// The tax a payout on `payoutDate` gets from the snapshot in force that day, halved in the
  /// half-tax month. A job's own half-tax month wins even when unset.
  init(snapshot: WageSnapshot?, payoutDate: String, job: Job?, settings: UserSettings?) {
    self = Self(
      enabled: snapshot?.effectiveTaxEnabled ?? false,
      percentage: snapshot?.effectiveTaxPercentage ?? 0
    ).adjusted(
      payoutMonth: PayPeriodCalendar.components(payoutDate)?.month ?? 1,
      halfTaxMonth: job.map(\.half_tax_month) ?? settings?.half_tax_month)
  }

  func adjusted(payoutMonth: Int, halfTaxMonth: Int?) -> PayoutTaxSettings {
    let rate = percentage.isFinite ? min(max(percentage, 0), 100) : 0
    return PayoutTaxSettings(
      enabled: enabled,
      percentage: enabled ? (halfTaxMonth == payoutMonth ? rate / 2 : rate) : 0
    )
  }

  /// Calculate net amount after tax
  func netAmount(from gross: Double) -> Double {
    guard enabled else { return gross }
    return gross * (1 - percentage / 100)
  }
}
