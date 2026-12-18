import Foundation

// Finds the user's own supplement rules that are paid on top of an agreement's rule for the same
// hours. Port of supplementStacking.ts in backend/convex/lib/shared/payroll. The two return the
// same indexes, and SupplementStackingVectorTests locks them together.
//
// Pay ignores origin. Overlapping supplements pay the highest rate within a stacking group and add
// the groups together, and a rule with no group shares the "" group. A local rule that overlaps an
// agreement rule in another group is therefore paid in addition to it. That is a conflict when the
// agreement started paying for the same hours after the user added their own rule.
//
// The check reads each rule's days and clock window, like WagePeriodBuilder does, and cannot know
// which shifts the user works. It reports an overlap only when both rules can apply on one weekday
// at one time:
//
// - `dates` and `excludedDates` narrow a rule to the weekdays of the dates left. A rule with no date
//   left never applies. `excludedDates` on a rule without `dates` is ignored.
// - `shiftStartDates` narrows a rule to the weekdays of those dates, the day before and the day
//   after, because a shift started on a date reaches the next day and a window from the day before
//   reaches into it. An empty list means the rule never applies. `excludedShiftStartDates` is ignored.
// - `shiftStartBefore` is ignored, except "00:00" and unreadable times, which no shift starts before.
// - Two rules limited to different dates on the same weekday count as overlapping.
// - A rule pays when its fixed `rate` is above 0, or when it has no valid `rate` and its `percent` or
//   `minimumRate` is above 0. A rule that pays nothing never conflicts.

/// A local rule that adds to agreement rules for the same hours.
struct SupplementStackingConflict: Equatable, Sendable {
  /// Index in the rules of a local rule that adds to an agreement rule.
  let localIndex: Int
  /// Indexes of the agreement rules it overlaps in another stacking group, in rule order.
  let agreementIndexes: [Int]
}

extension [SupplementRule] {
  /// Local rules that overlap an agreement rule in time and sit in another stacking group, so pay
  /// adds them together. Rules with origin `.local` are the user's, every other rule is the
  /// agreement's. The conflicts come in rule order.
  func stackingConflicts() -> [SupplementStackingConflict] {
    let windows = map(SupplementRuleWindow.init(rule:))
    var conflicts: [SupplementStackingConflict] = []
    for (localIndex, local) in enumerated() where local.isLocal {
      guard let localWindow = windows[localIndex] else { continue }
      let agreementIndexes = indices.filter { index in
        guard !self[index].isLocal, let window = windows[index] else { return false }
        return (self[index].stackingGroup ?? "") != (local.stackingGroup ?? "")
          && localWindow.overlaps(window)
      }
      if !agreementIndexes.isEmpty {
        conflicts.append(
          SupplementStackingConflict(localIndex: localIndex, agreementIndexes: agreementIndexes))
      }
    }
    return conflicts
  }
}

/// The days and clock window a rule can apply on. Nil when it never applies or pays nothing.
private struct SupplementRuleWindow {
  let weekdays: Set<Int>
  let from: Int
  /// Minutes from `from` to the end of the window, at most a day.
  let length: Int

  private static let minutesPerDay = 24 * 60

  init?(rule: SupplementRule) {
    guard Self.paysSomething(rule), let from = Self.clockMinutes(rule.from),
      let to = Self.clockMinutes(rule.to)
    else { return nil }
    if let limit = rule.shiftStartBefore {
      guard let before = Self.clockMinutes(limit), before > 0 else { return nil }
    }

    var weekdays = Set(rule.days.filter { (1...7).contains($0) })
    if let dates = rule.dates {
      let excluded = Set(rule.excludedDates ?? [])
      weekdays.formIntersection(
        Self.weekdays(of: dates.filter { !excluded.contains($0) }, spread: 0))
    }
    if let dates = rule.shiftStartDates {
      weekdays.formIntersection(Self.weekdays(of: dates, spread: 1))
    }
    guard !weekdays.isEmpty else { return nil }
    self.weekdays = weekdays
    self.from = from
    // The same start and end is a whole day, as in WagePeriodBuilder.
    length = to > from ? to - from : to + Self.minutesPerDay - from
  }

  /// True when some minute is in both windows. Weekdays name the day each window starts.
  func overlaps(_ other: SupplementRuleWindow) -> Bool {
    for dayA in weekdays {
      for dayB in other.weekdays {
        // A window reaches less than a day past its start, so only the nearest starts of the
        // other can meet it.
        let forward = (dayB - dayA + 7) % 7
        for days in [forward, forward - 7] {
          let otherStart = days * Self.minutesPerDay + other.from
          if from < otherStart + other.length && otherStart < from + length { return true }
        }
      }
    }
    return false
  }

  private static func paysSomething(_ rule: SupplementRule) -> Bool {
    if let rate = rule.rate, rate.isFinite, rate >= 0 { return rate > 0 }
    if let percent = rule.percent, percent.isFinite, percent >= 0 {
      return percent > 0 || (rule.minimumRate.map { $0.isFinite && $0 > 0 } ?? false)
    }
    return false
  }

  /// Minutes since midnight for "H:mm" or "HH:mm", up to "24:00".
  private static func clockMinutes(_ value: String) -> Int? {
    let parts = value.split(separator: ":", omittingEmptySubsequences: false)
    guard parts.count == 2, (1...2).contains(parts[0].count), parts[1].count == 2,
      parts.allSatisfy({ $0.allSatisfy { $0.isASCII && $0.isNumber } }),
      let hours = Int(parts[0]), let minutes = Int(parts[1]),
      minutes < 60, hours <= 24, hours < 24 || minutes == 0
    else { return nil }
    return hours * 60 + minutes
  }

  /// The weekdays of the dates, widened by `spread` days each way. Monday is 1.
  private static func weekdays(of dates: [String], spread: Int) -> Set<Int> {
    var result = Set<Int>()
    for date in dates {
      guard let weekday = isoWeekday(date) else { continue }
      for offset in -spread...spread {
        result.insert(((weekday - 1 + offset) % 7 + 7) % 7 + 1)
      }
    }
    return result
  }

  /// Monday is 1. Nil for text that is not a calendar date.
  private static func isoWeekday(_ date: String) -> Int? {
    let parts = date.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
      parts.allSatisfy({ $0.allSatisfy { $0.isASCII && $0.isNumber } }),
      let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2]),
      (1...12).contains(month)
    else { return nil }
    let isLeapYear = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
    let daysInMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    guard (1...daysInMonth[month - 1]).contains(day) else { return nil }
    // Days since 1970-01-01, a Thursday.
    let shiftedYear = month <= 2 ? year - 1 : year
    let era = Int((Double(shiftedYear) / 400).rounded(.down))
    let yearOfEra = shiftedYear - era * 400
    let dayOfYear = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1
    let dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear
    let daysSinceEpoch = era * 146_097 + dayOfEra - 719_468
    return ((daysSinceEpoch + 3) % 7 + 7) % 7 + 1
  }
}
