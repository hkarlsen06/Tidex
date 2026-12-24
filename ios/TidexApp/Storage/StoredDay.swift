import Foundation
import Synchronization

/// A day value is a calendar date without a time: a shift's date, an event's start and end, a pay
/// rate's start and a payment's dates. The store keeps each one as the first instant of that day
/// in the time zone the phone was in, so the same instant is the evening before once the phone is
/// further west.
///
/// The store therefore remembers the zone its day values belong to (the anchor).
/// `LocalStoreActor.anchorStoredDays` moves the values when the phone's zone changes, and until
/// it has, `string(for:)` reads a value in the zone it was written in.
internal enum StoredDay {
  internal static let anchorDefaultsKey: String = "localStore.storedDayTimeZone"

  private static let secondsPerDay: Double = 86_400
  private static let secondsPerQuarterHour: Double = 900
  /// `guessedDay` reads a value as a midnight written at an offset up to this far east of UTC,
  /// or up to 24 hours less than this to the west.
  private static let guessEasternLimit: Double = 13.75 * 3_600

  private static let anchorZone: Mutex<TimeZone?> = Mutex(
    anchorDefaults()?.string(forKey: anchorDefaultsKey).flatMap { TimeZone(identifier: $0) })

  /// The zone the stored day values belong to. Nil until a store has been checked once, and
  /// then every value reads in the phone's zone, as it did before the store kept an anchor.
  internal static var anchor: TimeZone? {
    anchorZone.withLock { $0 }
  }

  /// Kept beside the store in the App Group container, so a backup restores both together.
  internal static func anchorDefaults() -> UserDefaults? {
    WidgetAppGroup.sharedUserDefaults() ?? .standard
  }

  internal static func setAnchor(_ zone: TimeZone?, defaults: UserDefaults? = anchorDefaults()) {
    anchorZone.withLock { $0 = zone }
    if let zone {
      defaults?.set(zone.identifier, forKey: anchorDefaultsKey)
    } else {
      defaults?.removeObject(forKey: anchorDefaultsKey)
    }
  }

  // MARK: - Reading

  /// The calendar date (YYYY-MM-DD) a stored day value stands for.
  internal static func string(
    for stored: Date,
    anchor: TimeZone? = StoredDay.anchor,
    zone: TimeZone = Date.localTimeZone
  ) -> String {
    FormatterCache.isoDateFormatter(timeZone: readingZone(for: stored, anchor: anchor, zone: zone))
      .string(from: stored)
  }

  /// The zone a stored value reads in. That is the anchor, except for a value written after the
  /// phone changed zone and before the store moved its values: that one starts a day in the new
  /// zone and not in the anchor.
  private static func readingZone(for stored: Date, anchor: TimeZone?, zone: TimeZone) -> TimeZone {
    guard let anchor, anchor.identifier != zone.identifier else {
      return zone
    }
    if isStartOfDay(stored, in: zone), !isStartOfDay(stored, in: anchor) {
      return zone
    }
    return anchor
  }

  internal static func isStartOfDay(_ date: Date, in zone: TimeZone) -> Bool {
    calendar(in: zone).startOfDay(for: date) == date
  }

  /// The first instant of the day a picked date falls on. A date picker can hand over any time
  /// of day, and a day is stored as its first instant.
  internal static func startOfDay(of date: Date, in zone: TimeZone = Date.localTimeZone) -> Date {
    calendar(in: zone).startOfDay(for: date)
  }

  /// The first instant of a calendar date (YYYY-MM-DD) in a zone, which is how a day is stored.
  internal static func startOfDay(_ day: String, in zone: TimeZone) -> Date? {
    FormatterCache.isoDateFormatter(timeZone: zone).date(from: day).map {
      calendar(in: zone).startOfDay(for: $0)
    }
  }

  // MARK: - Moving

  /// The same calendar date stored for `zone`, for a value that belongs to `anchor`.
  internal static func moved(_ stored: Date, from anchor: TimeZone, to zone: TimeZone) -> Date {
    startOfDay(string(for: stored, anchor: anchor, zone: zone), in: zone) ?? stored
  }

  /// A value stored for `zone` when the zone it was written in is unknown, which is the state of
  /// a store from before the anchor existed.
  ///
  /// A value that starts a day in `zone` stays as it is, so nothing changes on a phone that
  /// stayed in one zone. Any other value was written elsewhere. `syncedDay` is the date the
  /// server holds for it, which is exact, and a caller passes it only for a value without an
  /// unsent edit. Without it the date is guessed from the instant.
  internal static func settled(
    _ stored: Date, syncedDay: @autoclosure () -> String?, in zone: TimeZone
  ) -> Date {
    if isStartOfDay(stored, in: zone) {
      return stored
    }
    let day: String =
      syncedDay() ?? guessedDay(for: stored)
      ?? FormatterCache.isoDateFormatter(timeZone: zone).string(from: stored)
    return startOfDay(day, in: zone) ?? stored
  }

  /// The date of a midnight written in an unknown zone. A local midnight is the date's UTC
  /// midnight minus the zone's offset, so the UTC midnight next to the value gives the date.
  ///
  /// It is right for an offset from -10:00 to +13:45, which covers New Zealand in summer, Samoa
  /// and Tonga. A value written at -11:00 or -12:00 (American Samoa, Niue, Midway) reads a day
  /// late, and one written at +14:00 (Kiritimati) a day early. Nil when the value is not on a
  /// quarter hour, because then it is no zone's midnight.
  internal static func guessedDay(for stored: Date) -> String? {
    let seconds: Double = stored.timeIntervalSince1970
    guard (seconds / secondsPerQuarterHour).rounded(.down) * secondsPerQuarterHour == seconds
    else {
      return nil
    }
    let dayIndex: Double = ((seconds + guessEasternLimit) / secondsPerDay).rounded(.down)
    return FormatterCache.isoDateFormatter(timeZone: .gmt)
      .string(from: Date(timeIntervalSince1970: dayIndex * secondsPerDay))
  }

  private static func calendar(in zone: TimeZone) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar
  }
}
