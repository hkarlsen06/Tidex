import Foundation

/// ISO 8601 timestamps as Supabase, PostgREST and Convex send them, with or without fractional seconds.
enum ISO8601Timestamp {
  private static let fractional = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
  private static let whole = Date.ISO8601FormatStyle()

  private enum FastParseResult {
    case parsed(Date)
    case invalid
    case fallback
  }

  static func date(from string: String) -> Date? {
    switch parseFastRFC3339(string) {
    case .parsed(let date):
      return date
    case .invalid:
      return nil
    case .fallback:
      return (try? fractional.parse(string)) ?? (try? whole.parse(string))
    }
  }

  /// Formats with millisecond precision, e.g. `2026-09-28T10:15:30.123Z`.
  static func string(from date: Date) -> String {
    if let fast = formatFastUTC(date: date, fractionDigits: 3) {
      return fast
    }
    return fractional.format(date)
  }

  /// Formats with microsecond precision, e.g. `2026-09-28T10:15:30.123456Z`.
  /// Postgres stores microseconds. A sync cursor needs all of them, because a millisecond cursor
  /// sorts before its own row, so `updated_at > cursor` returns that row again and every row
  /// that shares its timestamp.
  static func microsecondString(from date: Date) -> String {
    if let fast = formatFastUTC(date: date, fractionDigits: 6) {
      return fast
    }
    let micros = (date.timeIntervalSince1970 * 1_000_000).rounded()
    let seconds = (micros / 1_000_000).rounded(.down)
    let fraction = Int(micros - seconds * 1_000_000)
    let wholeSeconds = whole.format(Date(timeIntervalSince1970: seconds)).dropLast()  // drops "Z"
    return wholeSeconds + String(format: ".%06dZ", fraction)
  }

  // MARK: - Fast UTF-8 RFC3339 Path

  private static func parseFastRFC3339(_ string: String) -> FastParseResult {
    // Minimum valid length: "YYYY-MM-DDTHH:MM:SSZ" (20 bytes).
    let utf8 = string.utf8
    guard utf8.count >= 20 else { return .fallback }
    return string.utf8.withContiguousStorageIfAvailable { bytes in
      parseFastBytes(bytes)
    }
      ?? Array(utf8).withUnsafeBufferPointer { bytes in
        parseFastBytes(bytes)
      }
  }

  private struct CivilDate {
    let year: Int
    let month: Int
    let day: Int
  }

  private enum DateTimeParseResult {
    case parsed(CivilDate, Int64)
    case invalid
    case fallback
  }

  private static func parseFastBytes(_ bytes: UnsafeBufferPointer<UInt8>) -> FastParseResult {
    let date: CivilDate
    let clock: Int64
    switch parseDateAndTime(bytes) {
    case .parsed(let parsedDate, let parsedClock):
      date = parsedDate
      clock = parsedClock
    case .invalid:
      return .invalid
    case .fallback:
      return .fallback
    }
    var index = 19
    guard let nanoseconds = parseFraction(bytes, index: &index),
      let tzOffsetSeconds = parseTimezoneOffset(bytes, from: index)
    else { return .fallback }

    let days = daysFromCivil(year: date.year, month: date.month, day: date.day)
    let wholeSeconds = days * 86_400 + clock - tzOffsetSeconds
    return .parsed(
      Date(timeIntervalSince1970: Double(wholeSeconds) + Double(nanoseconds) / 1_000_000_000)
    )
  }

  private static func parseDateAndTime(_ bytes: UnsafeBufferPointer<UInt8>) -> DateTimeParseResult {
    guard bytes.count >= 20,
      bytes[4] == 0x2D,  // '-'
      bytes[7] == 0x2D,  // '-'
      bytes[10] == 0x54 || bytes[10] == 0x74,  // 'T' or 't'
      bytes[13] == 0x3A,  // ':'
      bytes[16] == 0x3A  // ':'
    else { return .fallback }

    guard
      let year = parseFourDigits(bytes, at: 0),
      let month = parseTwoDigits(bytes, at: 5),
      let day = parseTwoDigits(bytes, at: 8),
      let hour = parseTwoDigits(bytes, at: 11),
      let minute = parseTwoDigits(bytes, at: 14),
      let second = parseTwoDigits(bytes, at: 17)
    else { return .fallback }

    guard (1...12).contains(month),
      (1...daysInMonth(year: year, month: month)).contains(day),
      (0...23).contains(hour),
      (0...59).contains(minute)
    else { return .invalid }

    guard (0...59).contains(second) else {
      return second == 60 ? .fallback : .invalid
    }

    let clock = Int64(hour) * 3_600 + Int64(minute) * 60 + Int64(second)
    return .parsed(CivilDate(year: year, month: month, day: day), clock)
  }

  private static func parseFraction(
    _ bytes: UnsafeBufferPointer<UInt8>,
    index: inout Int
  ) -> Int64? {
    guard index < bytes.count, bytes[index] == 0x2E else { return 0 }  // '.'
    index += 1
    let start = index
    var nanoseconds: Int64 = 0
    var scale: Int64 = 100_000_000
    while index < bytes.count {
      let byte = bytes[index]
      guard byte >= 0x30, byte <= 0x39 else { break }
      if scale > 0 {
        nanoseconds += Int64(byte - 0x30) * scale
        scale /= 10
      }
      index += 1
    }
    return index > start ? nanoseconds : nil
  }

  private static func parseTimezoneOffset(
    _ bytes: UnsafeBufferPointer<UInt8>,
    from index: Int
  ) -> Int64? {
    guard index < bytes.count else { return nil }
    let tzByte = bytes[index]
    if tzByte == 0x5A || tzByte == 0x7A {  // 'Z' or 'z'
      return index + 1 == bytes.count ? 0 : nil
    }
    guard tzByte == 0x2B || tzByte == 0x2D,  // '+' or '-'
      index + 6 == bytes.count,
      bytes[index + 3] == 0x3A,  // ':'
      let tzHour = parseTwoDigits(bytes, at: index + 1),
      let tzMinute = parseTwoDigits(bytes, at: index + 4),
      (0...23).contains(tzHour),
      (0...59).contains(tzMinute)
    else { return nil }
    let magnitude = Int64(tzHour * 3_600 + tzMinute * 60)
    return tzByte == 0x2B ? magnitude : -magnitude
  }
}

extension ISO8601Timestamp {
  private static func formatFastUTC(date: Date, fractionDigits: Int) -> String? {
    let rawSeconds = date.timeIntervalSince1970
    guard rawSeconds.isFinite else { return nil }

    let scale: Double = fractionDigits == 6 ? 1_000_000 : 1_000
    let scaleInt: Int64 = fractionDigits == 6 ? 1_000_000 : 1_000
    let scaledRounded = (rawSeconds * scale).rounded()
    // Keep well within exact Double integer range (2^53) and 4-digit year range (0000...9999).
    guard scaledRounded >= -62_167_219_200 * scale,
      scaledRounded < 253_402_300_800 * scale
    else { return nil }

    let (wholeSeconds, fraction) = euclideanDivMod(Int64(scaledRounded), by: scaleInt)
    let (days, secondsOfDay64) = euclideanDivMod(wholeSeconds, by: 86_400)
    let civil = civilFromDays(days)
    guard (0...9_999).contains(civil.year) else { return nil }

    return renderUTCString(
      civil: civil,
      secondsOfDay: Int(secondsOfDay64),
      fraction: Int(fraction),
      fractionDigits: fractionDigits
    )
  }

  private static func euclideanDivMod(_ value: Int64, by divisor: Int64) -> (Int64, Int64) {
    let quotient = value / divisor
    let remainder = value % divisor
    if remainder >= 0 {
      return (quotient, remainder)
    }
    return (quotient - 1, remainder + divisor)
  }

  private static func renderUTCString(
    civil: CivilDate,
    secondsOfDay: Int,
    fraction: Int,
    fractionDigits: Int
  ) -> String {
    let hour = secondsOfDay / 3_600
    let minute = (secondsOfDay % 3_600) / 60
    let second = secondsOfDay % 60
    let length = 21 + fractionDigits  // "YYYY-MM-DDTHH:MM:SS." (20) + fraction + "Z" (1)

    return String(unsafeUninitializedCapacity: length) { buffer in
      writeFourDigits(civil.year, to: buffer, at: 0)
      buffer[4] = 0x2D  // '-'
      writeTwoDigits(civil.month, to: buffer, at: 5)
      buffer[7] = 0x2D  // '-'
      writeTwoDigits(civil.day, to: buffer, at: 8)
      buffer[10] = 0x54  // 'T'
      writeTwoDigits(hour, to: buffer, at: 11)
      buffer[13] = 0x3A  // ':'
      writeTwoDigits(minute, to: buffer, at: 14)
      buffer[16] = 0x3A  // ':'
      writeTwoDigits(second, to: buffer, at: 17)
      buffer[19] = 0x2E  // '.'
      var remaining = fraction
      for offset in stride(from: fractionDigits - 1, through: 0, by: -1) {
        buffer[20 + offset] = UInt8(0x30 + (remaining % 10))
        remaining /= 10
      }
      buffer[20 + fractionDigits] = 0x5A  // 'Z'
      return length
    }
  }

  @inline(__always)
  private static func parseTwoDigits(_ bytes: UnsafeBufferPointer<UInt8>, at index: Int) -> Int? {
    let d0 = bytes[index]
    let d1 = bytes[index + 1]
    guard d0 >= 0x30, d0 <= 0x39, d1 >= 0x30, d1 <= 0x39 else { return nil }
    return Int(d0 - 0x30) * 10 + Int(d1 - 0x30)
  }

  @inline(__always)
  private static func parseFourDigits(_ bytes: UnsafeBufferPointer<UInt8>, at index: Int) -> Int? {
    guard let hi = parseTwoDigits(bytes, at: index),
      let lo = parseTwoDigits(bytes, at: index + 2)
    else { return nil }
    return hi * 100 + lo
  }

  @inline(__always)
  private static func writeTwoDigits(
    _ value: Int,
    to buffer: UnsafeMutableBufferPointer<UInt8>,
    at index: Int
  ) {
    buffer[index] = UInt8(0x30 + (value / 10))
    buffer[index + 1] = UInt8(0x30 + (value % 10))
  }

  @inline(__always)
  private static func writeFourDigits(
    _ value: Int,
    to buffer: UnsafeMutableBufferPointer<UInt8>,
    at index: Int
  ) {
    writeTwoDigits(value / 100, to: buffer, at: index)
    writeTwoDigits(value % 100, to: buffer, at: index + 2)
  }

  private static func daysInMonth(year: Int, month: Int) -> Int {
    switch month {
    case 1, 3, 5, 7, 8, 10, 12: return 31
    case 4, 6, 9, 11: return 30
    case 2:
      return (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) ? 29 : 28
    default: return 0
    }
  }

  /// Howard Hinnant's proleptic Gregorian days-from-civil algorithm (days since 1970-01-01).
  private static func daysFromCivil(year: Int, month: Int, day: Int) -> Int64 {
    let y = Int64(year) - (month <= 2 ? 1 : 0)
    let era = (y >= 0 ? y : y - 399) / 400
    let yoe = y - era * 400
    let doy = (153 * Int64(month + (month > 2 ? -3 : 9)) + 2) / 5 + Int64(day) - 1
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
    return era * 146_097 + doe - 719_468
  }

  /// Howard Hinnant's proleptic Gregorian civil-from-days algorithm (days since 1970-01-01).
  private static func civilFromDays(_ days: Int64) -> CivilDate {
    let shifted = days + 719_468
    let era = (shifted >= 0 ? shifted : shifted - 146_096) / 146_097
    let doe = shifted - era * 146_097
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365
    let y = yoe + era * 400
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
    let mp = (5 * doy + 2) / 153
    let day = Int(doy - (153 * mp + 2) / 5 + 1)
    let month = Int(mp + (mp < 10 ? 3 : -9))
    let year = Int(y) + (month <= 2 ? 1 : 0)
    return CivilDate(year: year, month: month, day: day)
  }
}
