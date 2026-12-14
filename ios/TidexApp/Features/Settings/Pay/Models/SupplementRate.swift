import Foundation

/// A read-only rate can span two payroll rules when an agreement pays through midnight.
struct SupplementRate {
  enum Kind {
    case holidayShift, holidayEve, other
  }

  let rule: SupplementRule
  let kind: Kind

  static func rows(_ rules: [SupplementRule]) -> [Self] {
    var kinds = Array(repeating: Kind.other, count: rules.count)
    var continuations = Set<Int>()
    for (index, rule) in rules.enumerated() {
      guard let starts = rule.shiftStartDates, !starts.isEmpty,
        Set(rule.days) == Set(1...7), rule.to == "24:00",
        rule.excludedDates == nil, rule.excludedShiftStartDates == nil, rule.shiftStartBefore == nil
      else { continue }
      if rule.from == "00:00", rule.dates == nil, isHolidayCalendar(starts) {
        kinds[index] = .holidayShift
      } else if let followingDates = continuationDates(for: rule, starts: starts),
        let continuation = rules.indices.first(where: {
          !continuations.contains($0) && continues(rule, with: rules[$0], on: followingDates)
        })
      {
        kinds[index] = .holidayEve
        continuations.insert(continuation)
      }
    }
    return rules.indices.compactMap { index in
      continuations.contains(index) ? nil : Self(rule: rules[index], kind: kinds[index])
    }
  }

  static func isHolidayCalendar(_ dates: [String]) -> Bool {
    let holidays = years(in: dates).flatMap { NorwegianHolidays.getHolidays(for: $0).map(\.date) }
    return !dates.isEmpty && Set(dates) == Set(holidays)
  }

  private static func years(in dates: [String]) -> Set<Int> {
    Set(dates.compactMap { Int($0.prefix(4)) })
  }

  private static func continuationDates(for rule: SupplementRule, starts: [String]) -> Set<String>?
  {
    guard rule.from != "00:00", let dates = rule.dates, Set(dates) == Set(starts),
      Set(starts) == Set(years(in: starts).flatMap(NorwegianHolidays.holidayEves(for:)))
    else { return nil }
    let following = starts.compactMap { PayPeriodCalendar.adding(days: 1, to: $0) }
    return following.count == starts.count ? Set(following) : nil
  }

  private static func continues(
    _ eve: SupplementRule, with next: SupplementRule, on dates: Set<String>
  ) -> Bool {
    guard next.from == "00:00", next.to == "24:00",
      Set(next.days) == Set(eve.days), Set(next.dates ?? []) == dates,
      Set(next.shiftStartDates ?? []) == Set(eve.shiftStartDates ?? []),
      next.excludedDates == nil, next.excludedShiftStartDates == nil, next.shiftStartBefore == nil
    else { return false }
    return eve.rate == next.rate && eve.percent == next.percent
      && eve.stackingGroup == next.stackingGroup && eve.minimumRate == next.minimumRate
      && eve.percentageBaseRate == next.percentageBaseRate
  }
}
