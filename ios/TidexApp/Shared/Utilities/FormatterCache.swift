import Foundation

enum FormatterCache {
  private static func cached<T: AnyObject>(_ key: String, builder: () -> T) -> T {
    let dict = Thread.current.threadDictionary
    if let cached = dict[key] as? T {
      return cached
    }
    let value = builder()
    dict[key] = value
    return value
  }

  static func isoDateFormatter(timeZone: TimeZone = Date.localTimeZone) -> DateFormatter {
    cached("tidex.isoDateFormatter.\(timeZone.identifier)") {
      let formatter = DateFormatter()
      formatter.calendar = Calendar(identifier: .gregorian)
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.timeZone = timeZone
      formatter.dateFormat = "yyyy-MM-dd"
      return formatter
    }
  }

  static func iso8601Formatter() -> ISO8601DateFormatter {
    cached("tidex.iso8601Formatter") {
      ISO8601DateFormatter()
    }
  }

  static func iso8601DateOnlyUTCFormatter() -> ISO8601DateFormatter {
    cached("tidex.iso8601DateOnlyUTCFormatter") {
      let formatter = ISO8601DateFormatter()
      formatter.formatOptions = [.withFullDate]
      formatter.timeZone = TimeZone(secondsFromGMT: 0)
      return formatter
    }
  }

  static func numberFormatter(includeDecimals: Bool, locale: Locale) -> NumberFormatter {
    let key =
      "tidex.numberFormatter.\(includeDecimals ? "decimals" : "no-decimals").\(locale.identifier)"
    return cached(key) {
      let formatter = NumberFormatter()
      formatter.numberStyle = .decimal
      formatter.minimumFractionDigits = includeDecimals ? 2 : 0
      formatter.maximumFractionDigits = includeDecimals ? 2 : 0
      formatter.locale = locale
      return formatter
    }
  }

  static func percentagePoints(
    _ value: Double,
    fractionDigits: Int = 0,
    locale: Locale = Locale.appLocale
  ) -> String {
    (value / 100).formatted(
      .percent
        .precision(.fractionLength(fractionDigits))
        .locale(locale)
    )
  }

  static func monthNameFormatter(locale: Locale = .appLocale) -> DateFormatter {
    cached("tidex.monthNameFormatter.\(locale.identifier)") {
      let formatter = DateFormatter()
      formatter.locale = locale
      // Gregorian, not Calendar.autoupdatingCurrent: a device set to a Buddhist or
      // Islamic calendar must still show the same month names as Gregorian, since
      // pay periods and shift dates are computed on the Gregorian calendar.
      formatter.calendar = .gregorianCurrent
      formatter.setLocalizedDateFormatFromTemplate("LLLL")
      return formatter
    }
  }

  static func shiftDateTimeFormatter(timeZone: TimeZone = .current) -> DateFormatter {
    cached("tidex.shiftDateTimeFormatter.\(timeZone.identifier)") {
      let formatter = DateFormatter()
      formatter.calendar = Calendar(identifier: .gregorian)
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.timeZone = timeZone
      formatter.dateFormat = "yyyy-MM-dd HH:mm"
      return formatter
    }
  }

  /// The instant of `time` on `date`. A strict formatter has no hour 24, so 24:00 is read as midnight
  /// at the end of that day.
  static func shiftDateTime(date: String, time: String, timeZone: TimeZone = .current) -> Date? {
    let formatter = shiftDateTimeFormatter(timeZone: timeZone)
    guard time.hasPrefix("24:00") else { return formatter.date(from: "\(date) \(time)") }
    return formatter.date(from: "\(date) 00:00").flatMap {
      Calendar.gregorian(in: timeZone).date(byAdding: .day, value: 1, to: $0)
    }
  }

  static func weekdayFormatter(locale: Locale = .appLocale) -> DateFormatter {
    cached("tidex.weekdayFormatter.\(locale.identifier)") {
      let formatter = DateFormatter()
      formatter.locale = locale
      // Gregorian for the same reason as monthNameFormatter above.
      formatter.calendar = .gregorianCurrent
      formatter.setLocalizedDateFormatFromTemplate("EEEE")
      return formatter
    }
  }

  static func hourMinuteFormatter(timeZone: TimeZone = Date.localTimeZone) -> DateFormatter {
    cached("tidex.hourMinuteFormatter.\(timeZone.identifier)") {
      let formatter = DateFormatter()
      formatter.calendar = Calendar(identifier: .gregorian)
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.timeZone = timeZone
      formatter.dateFormat = "HH:mm"
      return formatter
    }
  }

  static func abbreviatedMonthDayFormatter(locale: Locale = .appLocale) -> DateFormatter {
    cached("tidex.abbreviatedMonthDayFormatter.\(locale.identifier)") {
      let formatter = DateFormatter()
      formatter.locale = locale
      formatter.calendar = .gregorianCurrent
      formatter.setLocalizedDateFormatFromTemplate("MMM d")
      return formatter
    }
  }
}
