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

  /// The holiday supplement the user added before the shift's times changed, moved to these hours.
  /// A second one would pay the hours they share twice. A rule that pays none of these hours, such
  /// as one for the evening before a holiday, is a different supplement. A job's own rule is never
  /// taken for it.
  func earlierRule(in rules: [CustomSupplementRuleWithId]) -> CustomSupplementRuleWithId? {
    guard
      var rule = rules.first(where: {
        $0.isCustom && !$0.isLocal && $0.combination.isAddsOnTop && $0.percent == Self.percent
          && sharesHours(with: $0)
      })
    else { return nil }
    rule.from = from
    rule.to = to
    return rule
  }

  private func sharesHours(with rule: CustomSupplementRuleWithId) -> Bool {
    guard rule.from != rule.to,
      let (start, end) = WagePeriodBuilder.shiftMinutes(startTime: rule.from, endTime: rule.to),
      let (holidayStart, holidayEnd) = WagePeriodBuilder.shiftMinutes(startTime: from, endTime: to)
    else { return false }
    // A rule that runs past midnight also covers the early hours of the holiday.
    return [0, 24 * 60].contains { start - $0 < holidayEnd && holidayStart < end - $0 }
  }

  /// The rule the editor opens with: +100% over the holiday hours, paid on top.
  func draftRule() -> CustomSupplementRuleWithId {
    var rule = CustomSupplementRuleWithId(from: from, to: to, percent: Self.percent)
    rule.combination = .newAddOn()
    return rule
  }

  private static func nextDay(after date: Date) -> Date? {
    Calendar.gregorianCurrent.date(byAdding: .day, value: 1, to: date)
  }
}
