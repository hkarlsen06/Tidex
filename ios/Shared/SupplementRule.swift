import Foundation

// MARK: - Supplement Rule

/// Supplement rule for time-based wage additions
/// Matches the TypeScript SupplementRule type from lib/payroll/types.ts
struct SupplementRule: Codable, Equatable, Sendable {
  /// Weekdays this rule applies to (1-7 where 1=Monday, 7=Sunday)
  let days: [Int]
  /// Start time (HH:mm) inclusive
  let from: String
  /// End time (HH:mm) exclusive
  let to: String
  /// Fixed NOK per hour supplement (e.g., 22, 45, 110)
  let rate: Double?
  /// Percentage supplement (e.g., 50 for 50% of base rate)
  let percent: Double?
  var stackingGroup: String?
  let dates: [String]?
  let excludedDates: [String]?
  let shiftStartDates: [String]?
  let excludedShiftStartDates: [String]?
  let shiftStartBefore: String?
  let minimumRate: Double?
  let percentageBaseRate: Double?
  /// `.local` marks a rule the user added on top of a collective agreement. Pay ignores it.
  /// Missing means the agreement's own rule on tariff pay, and the user's rule on custom pay.
  var origin: SupplementOrigin?

  /// How this rule combines with other supplements that overlap it.
  var combination: SupplementCombination {
    get { SupplementCombination(stackingGroup: stackingGroup) }
    set { stackingGroup = newValue.stackingGroup }
  }

  init(
    days: [Int], from: String, to: String, rate: Double? = nil, percent: Double? = nil,
    stackingGroup: String? = nil, dates: [String]? = nil, excludedDates: [String]? = nil,
    shiftStartDates: [String]? = nil, excludedShiftStartDates: [String]? = nil,
    shiftStartBefore: String? = nil,
    minimumRate: Double? = nil, percentageBaseRate: Double? = nil, origin: SupplementOrigin? = nil
  ) {
    self.days = days
    self.from = from
    self.to = to
    self.rate = rate
    self.percent = percent
    self.stackingGroup = stackingGroup
    self.dates = dates
    self.excludedDates = excludedDates
    self.shiftStartDates = shiftStartDates
    self.excludedShiftStartDates = excludedShiftStartDates
    self.shiftStartBefore = shiftStartBefore
    self.minimumRate = minimumRate
    self.percentageBaseRate = percentageBaseRate
    self.origin = origin
  }

  var isLocal: Bool { origin == .local }
}

/// Who added a rule to a tariff snapshot. Agreement updates replace the agreement's rules and keep
/// the ones the user added.
enum SupplementOrigin: String, Codable, Equatable, Sendable {
  case local
}

extension [SupplementRule] {
  /// The agreement's own rules, without the ones the user added on top.
  var agreementRules: [SupplementRule] { filter { !$0.isLocal } }
  /// The rules the user added on top of an agreement.
  var localRules: [SupplementRule] { filter(\.isLocal) }
}

// MARK: - Supplement Combination

/// How a supplement combines with the others that overlap it, derived from `stackingGroup`.
/// The engine pays the highest rate inside each group and sums the groups. A rule with no group
/// shares the "" group, so overlapping ungrouped rules compete.
enum SupplementCombination: Equatable, Sendable {
  /// No group. Only the highest overlapping supplement counts.
  case highestWins
  /// The user's own switch. The rule has a group of its own, so it never competes with another.
  case addsOnTop(String)
  /// A group set by a collective agreement.
  case agreement(String)

  static let addOnPrefix = "add-on:"

  init(stackingGroup: String?) {
    guard let stackingGroup, !stackingGroup.isEmpty else {
      self = .highestWins
      return
    }
    self =
      stackingGroup.hasPrefix(Self.addOnPrefix)
      ? .addsOnTop(stackingGroup) : .agreement(stackingGroup)
  }

  var stackingGroup: String? {
    switch self {
    case .highestWins:
      return nil

    case .addsOnTop(let group), .agreement(let group):
      return group
    }
  }

  var isAddsOnTop: Bool {
    if case .addsOnTop = self { return true }
    return false
  }

  var isAgreement: Bool {
    if case .agreement = self { return true }
    return false
  }

  /// A group nobody else has, so two add-on rules never share one.
  static func newAddOn() -> Self {
    .addsOnTop(addOnPrefix + UUID().uuidString)
  }

  /// The combination after the user flips the switch. An add-on rule that stays on keeps its
  /// group, and an agreement group never changes.
  func settingAddsOnTop(_ isOn: Bool) -> Self {
    switch self {
    case .agreement:
      return self

    case .addsOnTop:
      return isOn ? self : .highestWins

    case .highestWins:
      return isOn ? .newAddOn() : self
    }
  }
}

extension [SupplementRule] {
  /// The rules as a job with custom pay shows them, where the user's switch is the only
  /// combination. The rules without a group, or else the largest agreement group, compete as
  /// before, and every other agreement group adds on top. Rules that shared a group still share
  /// one, so pay stays the same.
  func withUserCombinations() -> [SupplementRule] {
    var sizes: [String: Int] = [:]
    var hasHighestWins = false
    for rule in self {
      switch rule.combination {
      case .agreement(let group): sizes[group, default: 0] += 1
      case .highestWins: hasHighestWins = true
      case .addsOnTop: break
      }
    }
    let competing =
      hasHighestWins
      ? nil
      : sizes.min { ($1.value, $0.key) < ($0.value, $1.key) }?.key
    return map { rule in
      guard case .agreement(let group) = rule.combination else { return rule }
      var rule = rule
      rule.combination =
        group == competing
        ? .highestWins : .addsOnTop(SupplementCombination.addOnPrefix + "agreement-" + group)
      return rule
    }
  }
}

// MARK: - Custom Supplement Rule (Per-Shift)

/// Custom supplement rule saved on a shift (without days field)
/// Used for shift-specific supplement overrides
struct CustomSupplementRule: Codable, Equatable, Sendable {
  let from: String
  let to: String
  let rate: Double?
  let percent: Double?
  /// true = user-added, false/nil = from tariff
  let isCustom: Bool?
  var stackingGroup: String?
  var dates: [String]?
  var excludedDates: [String]?
  var shiftStartDates: [String]?
  var excludedShiftStartDates: [String]?
  var shiftStartBefore: String?
  var minimumRate: Double?
  var percentageBaseRate: Double?

  var combination: SupplementCombination {
    SupplementCombination(stackingGroup: stackingGroup)
  }
}

/// Container for custom supplements on a shift
struct CustomSupplementsData: Codable, Equatable, Sendable {
  let rules: [CustomSupplementRule]
}

/// Container for supplement rules snapshot
struct SupplementRulesSnapshot: Codable, Equatable, Sendable {
  let rules: [SupplementRule]

  init(rules: [SupplementRule]) {
    self.rules = rules
  }

  private enum CodingKeys: String, CodingKey {
    case rules
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    if let decodedRules = try? container.decode([SupplementRule].self, forKey: .rules) {
      rules = decodedRules
      return
    }

    let copyDirective = try container.decodeIfPresent(String.self, forKey: .rules)
    if copyDirective == "copy_current" {
      rules = []
      return
    }

    rules = try container.decode([SupplementRule].self, forKey: .rules)
  }
}

// MARK: - Wage Period

/// One supplement's share of a period's `supplementRate`: the winning rate of one stacking group
/// ("" for rules without a group), or the overtime premium. Display only; pay reads the total.
struct SupplementPart: Codable, Equatable, Hashable, Sendable {
  let group: String
  let rate: Double
  var overtime: Bool?

  /// The group of the part that shows a positive own-wage addition apart from the table rate.
  static let wageAdditionGroup = "wage-addition"

  var isOvertime: Bool { overtime == true }
}

/// A time period with associated wage rates after splitting by supplement rules
/// Note: fromMin/toMin are Double (not Int) to support exact proportional break deductions
/// as specified in lib/payroll/breaks.ts (TypeScript uses number which allows fractions)
struct WagePeriod: Codable, Equatable, Sendable {
  /// Start time in minutes from midnight (Double for precision in break deductions)
  let fromMin: Double
  /// End time in minutes from midnight (exclusive, Double for precision)
  let toMin: Double
  /// Base hourly rate in NOK
  let baseRate: Double
  /// Supplement per hour in NOK
  let supplementRate: Double
  /// Nil for older shared data that did not identify overtime periods.
  var isOvertime: Bool?
  /// The parts of `supplementRate`, sorted by group with the overtime premium first. Nil on older
  /// shared data.
  var supplements: [SupplementPart]?

  /// The supplement parts, or the whole supplement as one part when the period has none.
  var supplementParts: [SupplementPart] {
    if let supplements { return supplements }
    guard supplementRate > 0 else { return [] }
    return [
      SupplementPart(group: "", rate: supplementRate, overtime: isOvertime == true ? true : nil)
    ]
  }

  /// Total rate (base + supplement)
  var totalRate: Double { baseRate + supplementRate }

  /// Duration in minutes
  var durationMinutes: Double { toMin - fromMin }

  /// Duration in hours
  var durationHours: Double { durationMinutes / 60.0 }

  /// The same rates over other minutes.
  func with(fromMin: Double, toMin: Double) -> WagePeriod {
    WagePeriod(
      fromMin: fromMin, toMin: toMin, baseRate: baseRate, supplementRate: supplementRate,
      isOvertime: isOvertime, supplements: supplements)
  }
}

// MARK: - Break Method

/// Method for applying break deductions
enum BreakMethod: String, Codable, Equatable, CaseIterable, Sendable {
  /// Deduct break proportionally across all periods
  case proportional = "proportional"
  /// Deduct from base/lowest supplement periods first
  case baseOnly = "base_only"
  /// Deduct from end of shift
  case endOfShift = "end_of_shift"
  /// Deduct the minutes a set time after the shift starts, at the rates paid in those minutes
  case fixedOffset = "fixed_offset"
  /// No break deduction
  case none = "none"

  init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    let rawValue = try container.decode(String.self)
    self = Self(rawValue: rawValue) ?? .proportional
  }
}

// MARK: - Break Audit

/// Audit trail for break deduction
struct BreakAudit: Codable, Equatable, Sendable {
  let method: BreakMethod
  let thresholdHours: Double
  let deductedHours: Double
  let source: BreakAuditSource
  let appliedPauseWindows: [PauseWindow]?
  let notes: [String]

  init(
    method: BreakMethod,
    thresholdHours: Double,
    deductedHours: Double,
    source: BreakAuditSource = .none,
    appliedPauseWindows: [PauseWindow]? = nil,
    notes: [String]
  ) {
    self.method = method
    self.thresholdHours = thresholdHours
    self.deductedHours = deductedHours
    self.source = source
    self.appliedPauseWindows = appliedPauseWindows
    self.notes = notes
  }
}
