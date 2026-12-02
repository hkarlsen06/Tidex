import Foundation

struct OvertimeRuleDraft: Identifiable, Equatable {
  let id: UUID
  var days: Set<Int>
  var appliesOnHolidays: Bool
  var from: String
  var to: String
  var percent: Double
  var dates: [String]?
  var excludedDates: [String]?

  init(
    id: UUID = UUID(),
    days: Set<Int>,
    appliesOnHolidays: Bool,
    from: String,
    to: String,
    percent: Double
  ) {
    self.id = id
    self.days = days
    self.appliesOnHolidays = appliesOnHolidays
    self.from = from
    self.to = to
    self.percent = percent
    dates = nil
    excludedDates = nil
  }

  init(_ rule: OvertimeRule, id: UUID = UUID()) {
    self.id = id
    days = Set(rule.days)
    appliesOnHolidays = rule.appliesOnHolidays
    from = rule.from
    to = rule.to
    percent = rule.percent
    dates = rule.dates
    excludedDates = rule.excludedDates
  }

  /// Agreement rules for set dates, or rules that skip set dates. The editor shows them
  /// without changing them.
  var isCalendarRule: Bool { dates != nil || excludedDates != nil }

  func toRule() -> OvertimeRule {
    OvertimeRule(
      days: Array(days).sorted(),
      appliesOnHolidays: appliesOnHolidays,
      from: from,
      to: to,
      percent: percent,
      dates: dates,
      excludedDates: excludedDates
    )
  }
}

/// One line in the overtime pay list. It is one stored rule, or two that together run past
/// midnight: the evening part on `days` and the morning part on the day after each of them.
struct OvertimeRate: Equatable {
  enum Days: Equatable {
    /// Ordinary days, numbered 1 (Monday) to 7 (Sunday).
    case week(Set<Int>, alsoOnHolidays: Bool)
    case publicHolidays
  }

  static let dayMinutes = 24 * 60
  static let allDays = Set(1...7)

  var days: Days
  /// Minutes after midnight, 0 to 1439.
  var start: Int
  /// Minutes after midnight, 1 to 1440. An end at or before the start runs past midnight.
  var end: Int
  var percent: Double

  var isAllDay: Bool { start == 0 && end == Self.dayMinutes }
  var runsPastMidnight: Bool { end <= start }

  var isValid: Bool {
    guard percent.isFinite, percent > 0, (0..<Self.dayMinutes).contains(start),
      (1...Self.dayMinutes).contains(end)
    else { return false }
    switch days {
    case .week(let days, _): return !days.isEmpty && days.isSubset(of: Self.allDays)
    case .publicHolidays: return !runsPastMidnight
    }
  }

  /// The rules payroll reads. A rule for all seven days that also applies on holidays counts
  /// as a holiday-only rule, so a rate for every day leaves holidays to the holiday rate.
  func rules() -> [OvertimeRule] {
    switch days {
    case .publicHolidays:
      return [Self.rule(Self.allDays, holidays: true, start, end, percent)]
    case .week(let days, let alsoOnHolidays):
      let holidays = alsoOnHolidays && days != Self.allDays
      guard runsPastMidnight else {
        return [Self.rule(days, holidays: holidays, start, end, percent)]
      }
      return [
        Self.rule(days, holidays: holidays, start, Self.dayMinutes, percent),
        Self.rule(Set(days.map(Self.nextDay)), holidays: holidays, 0, end, percent),
      ]
    }
  }

  static func nextDay(_ day: Int) -> Int { day % 7 + 1 }

  static func time(_ minutes: Int) -> String {
    String(format: "%02d:%02d", minutes / 60, minutes % 60)
  }

  private static func rule(
    _ days: Set<Int>, holidays: Bool, _ start: Int, _ end: Int, _ percent: Double
  ) -> OvertimeRule {
    OvertimeRule(
      days: days.sorted(), appliesOnHolidays: holidays, from: time(start), to: time(end),
      percent: percent)
  }
}

extension OvertimeRate {
  /// Nil for a calendar rule and for a rule whose times payroll can't read.
  init?(_ rule: OvertimeRuleDraft) {
    guard !rule.isCalendarRule,
      let start = OvertimeConfig.timeToMinutes(rule.from),
      let end = OvertimeConfig.timeToMinutes(rule.to),
      start < end
    else { return nil }
    let holidayOnly = rule.appliesOnHolidays && rule.days == Self.allDays
    self.init(
      days: holidayOnly
        ? .publicHolidays : .week(rule.days, alsoOnHolidays: rule.appliesOnHolidays),
      start: start, end: end, percent: rule.percent)
  }
}

/// How the overtime editor lists, changes and checks the stored rules.
enum OvertimeRates {
  struct Row: Identifiable, Equatable {
    /// One rule, or the evening and morning rules of a rate that runs past midnight.
    let ruleIDs: [UUID]
    /// Nil when payroll can't read the rule's times.
    let rate: OvertimeRate?
    let rule: OvertimeRuleDraft

    var id: UUID { ruleIDs[0] }
  }

  enum Gap: Equatable {
    case day(Int, start: Int, end: Int)
    case publicHolidays
  }

  /// +50 % for every overtime hour, holidays included.
  static let oneRate =
    OvertimeRate(
      days: .week(OvertimeRate.allDays, alsoOnHolidays: false), start: 0, end: 1_440, percent: 50
    )
    .rules()
    + OvertimeRate(days: .publicHolidays, start: 0, end: 1_440, percent: 50).rules()

  /// The rules that aren't calendar rules, in stored order with holiday rates last.
  static func rows(_ rules: [OvertimeRuleDraft]) -> [Row] {
    let listed = rules.filter { !$0.isCalendarRule }
    let rates = Dictionary(
      uniqueKeysWithValues: listed.compactMap { rule in OvertimeRate(rule).map { (rule.id, $0) } })
    var mornings: [UUID: OvertimeRuleDraft] = [:]
    var used = Set<UUID>()
    for evening in listed where !used.contains(evening.id) {
      guard let rate = rates[evening.id],
        let morning = listed.first(where: {
          !used.contains($0.id) && $0.id != evening.id
            && isMorning(rates[$0.id], after: rate)
        })
      else { continue }
      mornings[evening.id] = morning
      used.formUnion([evening.id, morning.id])
    }
    let morningIDs = Set(mornings.values.map(\.id))
    let rows = listed.filter { !morningIDs.contains($0.id) }.map { rule -> Row in
      guard let morning = mornings[rule.id], var rate = rates[rule.id] else {
        return Row(ruleIDs: [rule.id], rate: rates[rule.id], rule: rule)
      }
      rate.end = OvertimeConfig.timeToMinutes(morning.to) ?? rate.end
      return Row(ruleIDs: [rule.id, morning.id], rate: rate, rule: rule)
    }
    return rows.filter { $0.rate?.days != .publicHolidays }
      + rows.filter { $0.rate?.days == .publicHolidays }
  }

  /// The rules with `row` replaced by `rate`. A nil rate removes the row, and a nil row adds
  /// the rate. Every other rule keeps its place and values.
  static func replacing(
    _ row: Row?, with rate: OvertimeRate?, in rules: [OvertimeRuleDraft]
  ) -> [OvertimeRuleDraft] {
    let ids = row?.ruleIDs ?? []
    let replacement = (rate?.rules() ?? []).enumerated().map { index, rule in
      OvertimeRuleDraft(rule, id: index < ids.count ? ids[index] : UUID())
    }
    guard let first = ids.first else { return rules + replacement }
    return rules.flatMap { rule -> [OvertimeRuleDraft] in
      if rule.id == first { return replacement }
      return ids.contains(rule.id) ? [] : [rule]
    }
  }

  /// The first hours no rule covers. Payroll ignores overtime until every hour has a rate.
  static func firstGap(in rules: [OvertimeRule]) -> Gap? {
    for day in 1...7 {
      if let gap = firstGap(in: intervals(rules, day: day, holiday: false)) {
        return .day(day, start: gap.start, end: gap.end)
      }
    }
    for day in 1...7 where firstGap(in: intervals(rules, day: day, holiday: true)) != nil {
      return .publicHolidays
    }
    return nil
  }

  /// Whether two rules cover the same hour, where payroll pays the higher percentage.
  static func hasOverlap(_ rules: [OvertimeRule]) -> Bool {
    for day in 1...7 {
      for holiday in [false, true] {
        var coveredUntil = 0
        for interval in intervals(rules, day: day, holiday: holiday).sorted(by: { $0.0 < $1.0 }) {
          if interval.0 < coveredUntil { return true }
          coveredUntil = max(coveredUntil, interval.1)
        }
      }
    }
    return false
  }

  /// What one overtime hour pays at `percent`, before supplements kept on top. This is the
  /// payroll formula: the base plus the percentage of the base times the agreement's multiplier.
  static func hourlyPay(percent: Double, wage: Double, config: OvertimeConfig) -> Double {
    let base = config.baseRate ?? wage
    return base + base * (config.premiumBaseMultiplier ?? 1) * percent / 100
  }

  /// The rate the percentage is taken from, when an agreement makes it differ from the wage.
  static func premiumBase(wage: Double, config: OvertimeConfig) -> Double? {
    guard config.baseRate != nil || (config.premiumBaseMultiplier ?? 1) != 1 else { return nil }
    return (config.baseRate ?? wage) * (config.premiumBaseMultiplier ?? 1)
  }

  private static func isMorning(_ rate: OvertimeRate?, after evening: OvertimeRate) -> Bool {
    guard case .week(let days, let holidays) = evening.days, evening.end == OvertimeRate.dayMinutes,
      evening.start > 0, let rate,
      rate.days == .week(Set(days.map(OvertimeRate.nextDay)), alsoOnHolidays: holidays)
    else { return false }
    return rate.start == 0 && rate.end <= evening.start && rate.percent == evening.percent
  }

  /// The same rules payroll checks for coverage: set-date rules never count, and a holiday-only
  /// rule counts only on holidays.
  private static func intervals(_ rules: [OvertimeRule], day: Int, holiday: Bool) -> [(Int, Int)] {
    rules.compactMap { rule in
      guard rule.dates == nil, rule.days.contains(day), OvertimeConfig.isValidRule(rule),
        holiday
          ? rule.appliesOnHolidays
          : !(rule.appliesOnHolidays && Set(rule.days) == OvertimeRate.allDays),
        let from = OvertimeConfig.timeToMinutes(rule.from),
        let to = OvertimeConfig.timeToMinutes(rule.to)
      else { return nil }
      return (from, to)
    }
  }

  private static func firstGap(in intervals: [(Int, Int)]) -> (start: Int, end: Int)? {
    var coveredUntil = 0
    for interval in intervals.sorted(by: { $0.0 < $1.0 }) {
      if interval.0 > coveredUntil { return (coveredUntil, interval.0) }
      coveredUntil = max(coveredUntil, interval.1)
    }
    return coveredUntil < OvertimeRate.dayMinutes ? (coveredUntil, OvertimeRate.dayMinutes) : nil
  }
}
