import Foundation

/// A +100% supplement the shift supplements editor offers when a shift touches a Norwegian
/// public holiday. The caller decides whether the job's pay already covers holidays.
struct HolidaySupplementSuggestion: Equatable {
  static let percent: Double = 100

  let holidayName: String
  /// Start of the holiday part of the shift (HH:mm).
  let from: String
  /// End of the holiday part of the shift (HH:mm, or 24:00).
  let to: String

  init(holidayName: String, from: String, to: String) {
    self.holidayName = holidayName
    self.from = from
    self.to = to
  }

  /// The suggestion for a shift, or nil when the user is outside Norway or the shift misses
  /// every public holiday.
  init?(
    shiftDate: String, startTime: String, endTime: String,
    region: Locale.Region? = Locale.current.region, appLocale: Locale = .appLocale
  ) {
    guard Locale.isNorwegianUser(region: region, appLocale: appLocale),
      let date = Date.fromISODateString(shiftDate),
      let window = Self.holidayWindow(
        shiftDate: shiftDate, startTime: startTime, endTime: endTime)
    else { return nil }
    let holidayDate =
      NorwegianHolidays.isPublicHoliday(date) ? date : Self.nextDay(after: date) ?? date
    guard
      let name = NorwegianHolidays.getHolidayName(
        holidayDate, locale: appLocale.isNorwegian ? "no" : "en")
    else { return nil }
    self.init(holidayName: name, from: window.from, to: window.to)
  }

  /// The part of the shift that falls on a public holiday, as a clock window.
  ///
  /// A shift-specific rule applies on every weekday and the engine places its window on the
  /// shift's day and on the next day. A shift that crosses midnight therefore gets a window up to
  /// 24:00 for a holiday start, and from 00:00 for a holiday that begins at midnight.
  static func holidayWindow(
    shiftDate: String, startTime: String, endTime: String,
    isHoliday: (Date) -> Bool = NorwegianHolidays.isPublicHoliday
  ) -> (from: String, to: String)? {
    guard let date = Date.fromISODateString(shiftDate),
      let (_, end) = WagePeriodBuilder.shiftMinutes(startTime: startTime, endTime: endTime)
    else { return nil }
    let startsOnHoliday = isHoliday(date)
    let crossesMidnight = end > 24 * 60
    // A 00:00–00:00 shift runs the whole day. Its rule needs 24:00, because the engine skips a
    // window whose ends are equal.
    guard crossesMidnight else {
      return startsOnHoliday ? (startTime, end == 24 * 60 ? "24:00" : endTime) : nil
    }

    let endsOnHoliday = nextDay(after: date).map(isHoliday) ?? false
    switch (startsOnHoliday, endsOnHoliday) {
    case (true, true):
      return ("00:00", "24:00")

    case (true, false):
      return (startTime, "24:00")

    case (false, true):
      return ("00:00", endTime)

    case (false, false):
      return nil
    }
  }

  /// Whether `rules` already holds this supplement, so the card has nothing left to offer.
  func isAccepted(in rules: [CustomSupplementRuleWithId]) -> Bool {
    rules.contains { $0.combination.isAddsOnTop && $0.from == from && $0.to == to }
  }

  /// The supplement this card added before the shift's times changed, moved to these hours. The
  /// card's own group marks it. Before 3.4.1 the card gave each rule a group of its own, so a +100%
  /// rule on top over exactly the holiday hours of the saved times counts too. The card never takes
  /// a rule that differs from one it would have added.
  func earlierRule(
    in rules: [CustomSupplementRuleWithId], savedWindow: (from: String, to: String)?
  ) -> CustomSupplementRuleWithId? {
    let added = { (rule: CustomSupplementRuleWithId) in
      guard let savedWindow else { return false }
      return rule.isCustom && !rule.isLocal && rule.combination.isAddsOnTop
        && rule.percent == Self.percent && rule.from == savedWindow.from
        && rule.to == savedWindow.to
    }
    guard
      var rule = rules.first(where: { $0.combination == Self.combination })
        ?? rules.first(where: added)
    else { return nil }
    rule.from = from
    rule.to = to
    rule.combination = Self.combination
    return rule
  }

  /// The rule the editor opens with: +100% over the holiday hours, paid on top.
  func draftRule() -> CustomSupplementRuleWithId {
    var rule = CustomSupplementRuleWithId(from: from, to: to, percent: Self.percent)
    rule.combination = Self.combination
    return rule
  }

  /// One group for every rule the card adds. Only the highest rule in a group counts, so two
  /// holiday supplements never pay the same hours twice.
  private static let combination = SupplementCombination.addsOnTop(
    SupplementCombination.addOnPrefix + "holiday")

  private static func nextDay(after date: Date) -> Date? {
    Calendar.gregorianCurrent.date(byAdding: .day, value: 1, to: date)
  }
}
