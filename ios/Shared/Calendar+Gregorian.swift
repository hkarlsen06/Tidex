import Foundation

private final class CachedGregorianCurrentCalendar {
  let timeZoneIdentifier: String
  let localeIdentifier: String
  let firstWeekday: Int
  let minimumDaysInFirstWeek: Int
  let calendar: Calendar

  init(current: Calendar) {
    timeZoneIdentifier = current.timeZone.identifier
    localeIdentifier = current.locale?.identifier ?? ""
    firstWeekday = current.firstWeekday
    minimumDaysInFirstWeek = current.minimumDaysInFirstWeek
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = current.timeZone
    cal.locale = current.locale
    cal.firstWeekday = current.firstWeekday
    cal.minimumDaysInFirstWeek = current.minimumDaysInFirstWeek
    calendar = cal
  }

  func matches(_ current: Calendar) -> Bool {
    timeZoneIdentifier == current.timeZone.identifier
      && localeIdentifier == (current.locale?.identifier ?? "")
      && firstWeekday == current.firstWeekday
      && minimumDaysInFirstWeek == current.minimumDaysInFirstWeek
  }
}

extension Calendar {
  private static let gregorianCurrentThreadKey = "tidex.calendar.gregorianCurrent"
  private static let gregorianZoneThreadKeyPrefix = "tidex.calendar.gregorian.zone."

  /// The Gregorian calendar, but otherwise following the user: current timezone, current
  /// locale, and the locale's week layout (first weekday, minimum days in first week).
  ///
  /// Pay periods, shift dates, month labels, and calendar grids are always Gregorian in this
  /// app. Reading them with `Calendar.current` or `Calendar.autoupdatingCurrent` on a device
  /// set to a non-Gregorian calendar (Buddhist, Islamic, etc.) misreads the year, mislabels
  /// months, and can land on a date hundreds of years away. Use this instead of
  /// `Calendar.current`/`Calendar.autoupdatingCurrent` everywhere in the app, its shared code,
  /// and its extensions, unless a call site genuinely needs the user's own calendar system.
  ///
  /// Cached per thread and invalidated whenever the user's timezone, locale, or week settings change.
  static var gregorianCurrent: Calendar {
    let current = Calendar.current
    if let cached = Thread.current.threadDictionary[gregorianCurrentThreadKey]
      as? CachedGregorianCurrentCalendar,
      cached.matches(current)
    {
      return cached.calendar
    }
    let created = CachedGregorianCurrentCalendar(current: current)
    Thread.current.threadDictionary[gregorianCurrentThreadKey] = created
    return created.calendar
  }

  /// A thread-cached Gregorian calendar pinned to `zone`.
  static func gregorian(in zone: TimeZone) -> Calendar {
    let key = gregorianZoneThreadKeyPrefix + zone.identifier
    if let cached = Thread.current.threadDictionary[key] as? Calendar {
      return cached
    }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    Thread.current.threadDictionary[key] = calendar
    return calendar
  }
}

extension Date.FormatStyle {
  /// Formats with the given calendar system instead of the user's, e.g. `.calendar(.gregorian)`.
  func calendar(_ identifier: Calendar.Identifier) -> Self {
    var style = self
    style.calendar = Calendar(identifier: identifier)
    return style
  }
}
