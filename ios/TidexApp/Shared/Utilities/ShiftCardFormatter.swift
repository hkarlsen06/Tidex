// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface file_types_order
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable legacy_objc_type line_length no_magic_numbers prefer_condition_list
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable required_deinit
import Foundation

struct ShiftCardDateParts: Equatable {
  let weekday: String
  let dayMonth: String
}

/// Shared formatting helpers for shift cards to avoid duplicated logic.
enum ShiftCardFormatter {
  private static let formatterCache = ShiftCardFormatterCache()

  static func dateParts(for isoDate: String) -> ShiftCardDateParts {
    guard let date = Date.fromISODateString(isoDate) else {
      return ShiftCardDateParts(weekday: "", dayMonth: "")
    }
    return dateParts(for: date)
  }

  static func dateParts(for date: Date) -> ShiftCardDateParts {
    ShiftCardDateParts(
      weekday: date.formatted(.dateTime.weekday(.wide).calendar(.gregorian)).sentenceCased(),
      dayMonth: date.formatted(.dateTime.day().month(.abbreviated).calendar(.gregorian))
    )
  }

  static func formattedHours(_ hours: Double, locale: Locale) -> String {
    let hoursLabel = String(localized: .commonHoursShort)
    let formattedHours = hours.formatted(.number.precision(.fractionLength(2)).locale(locale))
    return "\(formattedHours) \(hoursLabel)"
  }

  static func localizedTime(_ time: String, locale: Locale, format: String = "HH:mm") -> String {
    let hhmm = String(time.prefix(5))
    let parts = hhmm.split(separator: ":")
    guard parts.count >= 2,
      let hour = Int(parts[0]),
      let minute = Int(parts[1])
    else {
      return hhmm
    }
    if hour == 24, minute == 0 {
      return localizedTimeComponents(hours: 24, minutes: 0, locale: locale)
    }

    var components = DateComponents()
    components.calendar = Calendar(identifier: .gregorian)
    components.hour = hour
    components.minute = minute

    let date = components.date ?? Date()
    let formatter = formatterCache.formatter(locale: locale, format: format)
    return formatter.string(from: date)
  }

  static func localizedTimeRange(
    start: String,
    end: String,
    locale: Locale,
    separator: String = "–",
    format: String = "HH:mm"
  ) -> String {
    return
      "\(localizedTime(start, locale: locale, format: format))\(separator)\(localizedTime(closingTime(end), locale: locale, format: format))"
  }

  /// An end time as it reads: an end at midnight closes its day, so it is 24:00, also when an older
  /// entry stored it as 00:00.
  static func closingTime(_ end: String) -> String {
    let hhmm = String(end.prefix(5))
    return hhmm == "00:00" ? "24:00" : hhmm
  }

  private static func localizedTimeComponents(hours: Int, minutes: Int, locale: Locale) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = false
    formatter.minimumIntegerDigits = 2
    formatter.maximumIntegerDigits = 2
    let hoursString =
      formatter.string(from: NSNumber(value: hours)) ?? String(format: "%02d", hours)
    let minutesString =
      formatter.string(from: NSNumber(value: minutes)) ?? String(format: "%02d", minutes)
    return "\(hoursString):\(minutesString)"
  }
}

// `@unchecked` is safe because the lock guards `formatters`.
private final class ShiftCardFormatterCache: @unchecked Sendable {
  private var formatters: [String: DateFormatter] = [:]
  private let lock = NSLock()

  func formatter(locale: Locale, format: String) -> DateFormatter {
    let key = "\(locale.identifier)|\(format)"

    lock.lock()
    defer { lock.unlock() }

    if let cached = formatters[key] {
      return cached
    }

    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: locale.identifier)
    formatter.calendar = Calendar.gregorianCurrent
    formatter.dateFormat = format
    formatters[key] = formatter
    return formatter
  }
}
