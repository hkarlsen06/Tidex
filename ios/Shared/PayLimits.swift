import Foundation

/// The values the pay editors offer. These mirror `PAY_LIMITS` in
/// backend/convex/lib/shared/payroll/limits.ts, and `PayEngineVectorTests` fails when they differ.
/// Saved entries can hold older values outside these ranges, and both engines read those the same way.
enum PayLimits {
  struct Range: Equatable, Sendable, Decodable {
    let min: Double
    let max: Double
    let step: Double

    var closed: ClosedRange<Double> { min...max }
    /// For whole-minute values.
    var minutes: ClosedRange<Int> { Int(min)...Int(max) }
    var minuteStep: Int { Int(step) }
  }

  static let breakThresholdHours = Range(min: 1, max: 12, step: 0.5)
  static let breakMinutes = Range(min: 5, max: 120, step: 5)
  static let breakOffsetMinutes = Range(min: 0, max: 720, step: 15)
  static let dailyOvertimeHours = Range(min: 1, max: 24, step: 0.5)

  /// A daily overtime threshold the engines accept. Anything else turns the job's overtime off.
  static func isValidDailyThreshold(_ hours: Double) -> Bool {
    hours.isFinite && hours > 0 && hours <= 24
  }

  /// A first day for the daily threshold that the engines read: a real date as YYYY-MM-DD.
  static func isValidDailyThresholdFrom(_ date: String) -> Bool {
    let parts = date.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.map(\.count) == [4, 2, 2],
      parts.allSatisfy({ $0.allSatisfy { $0.isASCII && $0.isNumber } }),
      let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2])
    else { return false }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
    guard let resolved = calendar.date(from: DateComponents(year: year, month: month, day: day))
    else { return false }
    let back = calendar.dateComponents([.year, .month, .day], from: resolved)
    return back.year == year && back.month == month && back.day == day
  }
}
