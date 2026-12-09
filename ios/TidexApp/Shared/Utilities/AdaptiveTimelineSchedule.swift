import Foundation
import SwiftUI

/// A `TimelineSchedule` that only fires when displayed countdown text or shift state can change,
/// and stops emitting entries while `paused` is true (backgrounded, inactive tab, or off-screen).
struct AdaptiveTimelineSchedule: TimelineSchedule {
  let paused: Bool
  private let nextDate: @Sendable (Date) -> Date?

  init(paused: Bool = false, nextDate: @escaping @Sendable (Date) -> Date?) {
    self.paused = paused
    self.nextDate = nextDate
  }

  func entries(from startDate: Date, mode: TimelineScheduleMode) -> Entries {
    Entries(current: startDate, paused: paused, nextDate: nextDate)
  }

  struct Entries: Sequence, IteratorProtocol {
    private var nextValue: Date?
    private let paused: Bool
    private let nextDate: @Sendable (Date) -> Date?
    private var emittedFirst = false

    init(current: Date, paused: Bool, nextDate: @escaping @Sendable (Date) -> Date?) {
      self.nextValue = current
      self.paused = paused
      self.nextDate = nextDate
    }

    mutating func next() -> Date? {
      guard let current = nextValue else { return nil }
      if !emittedFirst {
        emittedFirst = true
        if paused {
          nextValue = nil
        } else {
          nextValue = Self.clampedNext(after: current, compute: nextDate)
        }
        return current
      }
      nextValue = Self.clampedNext(after: current, compute: nextDate)
      return current
    }

    private static func clampedNext(
      after date: Date,
      compute: @Sendable (Date) -> Date?
    ) -> Date? {
      guard let candidate = compute(date) else { return nil }
      // Never stall or loop backwards if floating-point rounding lands on `date`.
      return candidate > date ? candidate : date.addingTimeInterval(1)
    }
  }
}

// MARK: - Presets

extension AdaptiveTimelineSchedule {
  /// Stops all updates when `paused` is true; otherwise ticks every `interval` seconds.
  static func periodic(by interval: TimeInterval, paused: Bool = false) -> Self {
    let step = max(1, interval)
    return Self(paused: paused) { date in
      date.addingTimeInterval(step)
    }
  }

  /// Ticks every second until `endDate`, then stops completely.
  static func countdown(until endDate: Date?, paused: Bool = false) -> Self {
    Self(paused: paused) { date in
      guard let endDate, date < endDate else { return nil }
      return min(endDate, date.addingTimeInterval(1))
    }
  }

  /// Matches `ImpersonationExpirationFormatter`: 1/min above 1 hour, 1 Hz under 1 hour, stops at 0.
  static func impersonation(expiresAt: Date, paused: Bool = false) -> Self {
    Self(paused: paused) { date in
      let remaining = expiresAt.timeIntervalSince(date)
      guard remaining > 0 else { return nil }
      if remaining <= 3_600 {
        return min(expiresAt, date.addingTimeInterval(1))
      }
      let nextMinute = nextUnitBoundary(from: date, to: expiresAt, unitSeconds: 60)
      let secondsStart = expiresAt.addingTimeInterval(-3_600 + 0.05)
      return min(nextMinute, secondsStart > date ? secondsStart : nextMinute)
    }
  }

  /// Matches `CountdownFormatter.formatRelativeCountdown`:
  /// - >= 1 calendar day away: next local midnight
  /// - same day, compact: next hour boundary (>= 1h), minute boundary (>= 1m), 1 Hz (< 1m)
  /// - same day, full: next minute boundary (>= 12h), 1 Hz (< 12h)
  static func relativeCountdown(
    to target: Date,
    dayBoundaryReference: Date? = nil,
    compact: Bool = false,
    paused: Bool = false
  ) -> Self {
    Self(paused: paused) { date in
      nextRelativeCountdownDate(
        from: date,
        to: target,
        dayBoundaryReference: dayBoundaryReference ?? target,
        compact: compact
      )
    }
  }

  private struct ShiftIntervalSpec: Sendable {
    let start: Date
    let end: Date
    let compact: Bool
    let activeInterval: TimeInterval
    let stopAfterDayEnds: Bool
    let zone: TimeZone
  }

  /// Matches a shift's upcoming -> active -> past lifecycle.
  static func shiftInterval(
    start: Date,
    end: Date,
    compact: Bool = false,
    activeInterval: TimeInterval = 1,
    stopAfterDayEnds: Bool = false,
    zone: TimeZone = .current,
    paused: Bool = false
  ) -> Self {
    let spec = ShiftIntervalSpec(
      start: start,
      end: end,
      compact: compact,
      activeInterval: activeInterval,
      stopAfterDayEnds: stopAfterDayEnds,
      zone: zone
    )
    return Self(paused: paused) { date in
      nextShiftIntervalDate(from: date, spec: spec)
    }
  }

  /// Matches `NextShiftDayCard`: tracks the first shift whose `end > now`, stopping when none remain.
  static func nextShiftCard(
    intervals: [SharedShiftInterval],
    activeInterval: TimeInterval = 60,
    paused: Bool = false
  ) -> Self {
    Self(paused: paused) { date in
      guard let next = intervals.first(where: { $0.end > date }) else { return nil }
      let spec = ShiftIntervalSpec(
        start: next.start,
        end: next.end,
        compact: false,
        activeInterval: activeInterval,
        stopAfterDayEnds: false,
        zone: .current
      )
      return nextShiftIntervalDate(from: date, spec: spec)
    }
  }

  /// Matches `FriendCard`: combines compact shift status/progress ring with message relative timestamp.
  static func friendCard(
    shiftStart: Date?,
    shiftEnd: Date?,
    messageTimestamp: Date?,
    paused: Bool = false
  ) -> Self {
    Self(paused: paused) { date in
      var candidates: [Date] = []
      if let shiftStart, let shiftEnd {
        let spec = ShiftIntervalSpec(
          start: shiftStart,
          end: shiftEnd,
          compact: true,
          activeInterval: 30,
          stopAfterDayEnds: false,
          zone: .current
        )
        if let shiftNext = nextShiftIntervalDate(from: date, spec: spec) {
          candidates.append(shiftNext)
        }
      }
      if let messageTimestamp {
        candidates.append(nextMessageAgeDate(from: date, timestamp: messageTimestamp))
      }
      return candidates.min()
    }
  }

  /// Parses shift date/times in the local Gregorian calendar for dashboard/schedule countdowns.
  static func shift(
    shiftDate: String,
    startTime: String,
    endTime: String,
    compact: Bool = false,
    activeInterval: TimeInterval = 1,
    paused: Bool = false
  ) -> Self {
    guard
      let interval = SharedShiftInterval(
        date: shiftDate,
        startTime: startTime,
        endTime: endTime,
        timeZoneIdentifier: TimeZone.current.identifier
      )
    else {
      return .periodic(by: 60, paused: paused)
    }
    return .shiftInterval(
      start: interval.start,
      end: interval.end,
      compact: compact,
      activeInterval: activeInterval,
      paused: paused
    )
  }

  // MARK: - Boundary Math

  private static func nextMidnight(after date: Date, in zone: TimeZone = .current) -> Date {
    var calendar = Calendar.gregorianCurrent
    if calendar.timeZone != zone {
      calendar.timeZone = zone
    }
    let startOfDay = calendar.startOfDay(for: date)
    return calendar.date(byAdding: .day, value: 1, to: startOfDay)
      ?? date.addingTimeInterval(3_600)
  }

  private static func nextShiftIntervalDate(from date: Date, spec: ShiftIntervalSpec) -> Date? {
    if date < spec.start {
      let countdownNext = nextRelativeCountdownDate(
        from: date,
        to: spec.start,
        dayBoundaryReference: spec.start,
        compact: spec.compact
      )
      return min(spec.start, countdownNext)
    }
    if date < spec.end {
      return min(spec.end, date.addingTimeInterval(max(1, spec.activeInterval)))
    }
    if spec.stopAfterDayEnds {
      let calendar = Calendar.gregorian(in: spec.zone)
      let today = calendar.startOfDay(for: date)
      if spec.end <= today {
        return nil
      }
    }
    return nextRelativeCountdownDate(
      from: date,
      to: spec.end,
      dayBoundaryReference: spec.start,
      compact: spec.compact
    )
  }

  private static func nextRelativeCountdownDate(
    from date: Date,
    to target: Date,
    dayBoundaryReference: Date,
    compact: Bool
  ) -> Date {
    let calendar = Calendar.gregorianCurrent
    let fromMidnight = calendar.startOfDay(for: min(date, dayBoundaryReference))
    let toMidnight = calendar.startOfDay(for: max(date, dayBoundaryReference))
    let midnightDays = abs(
      calendar.dateComponents([.day], from: fromMidnight, to: toMidnight).day ?? 0)
    let midnight = nextMidnight(after: date)

    if midnightDays >= 1 {
      return target > date ? min(target, midnight) : midnight
    }

    let diff = target.timeIntervalSince(date)
    let absDiff = abs(diff)

    if compact {
      if absDiff < 60 {
        let nextSecond = date.addingTimeInterval(1)
        return diff > 0 ? min(target, nextSecond) : min(midnight, nextSecond)
      }
      let unit = absDiff >= 3_600 ? 3_600 : 60
      let boundary = nextUnitBoundary(from: date, to: target, unitSeconds: unit)
      return min(midnight, boundary)
    }

    // Full format shows seconds whenever under 12 hours on the same day.
    let twelveHours: TimeInterval = 12 * 3_600
    if absDiff < twelveHours {
      let nextSecond = date.addingTimeInterval(1)
      return diff > 0 ? min(target, nextSecond) : min(midnight, nextSecond)
    }

    let minuteBoundary = nextUnitBoundary(from: date, to: target, unitSeconds: 60)
    if diff > 0 {
      let secondsThreshold = target.addingTimeInterval(-twelveHours + 0.05)
      if secondsThreshold > date {
        return min(midnight, min(minuteBoundary, secondsThreshold))
      }
    }
    return min(midnight, minuteBoundary)
  }

  private static func nextUnitBoundary(from date: Date, to target: Date, unitSeconds: Int) -> Date {
    let diff = target.timeIntervalSince(date)
    let unit = Double(unitSeconds)
    if diff > 0 {
      let currentUnits = Int(diff) / unitSeconds
      let candidate = target.addingTimeInterval(-Double(currentUnits) * unit + 0.05)
      if candidate > date {
        return candidate
      }
      return target.addingTimeInterval(-Double(max(0, currentUnits - 1)) * unit + 0.05)
    }
    let elapsedUnits = Int(-diff) / unitSeconds
    return target.addingTimeInterval(Double(elapsedUnits + 1) * unit + 0.05)
  }

  private static func nextMessageAgeDate(from date: Date, timestamp: Date) -> Date {
    let age = date.timeIntervalSince(timestamp)
    if age < 60 {
      return max(date.addingTimeInterval(1), timestamp.addingTimeInterval(60.05))
    }
    if age < 3_600 {
      let elapsedMinutes = Int(age) / 60
      return timestamp.addingTimeInterval(Double(elapsedMinutes + 1) * 60 + 0.05)
    }
    if age < 86_400 {
      let elapsedHours = Int(age) / 3_600
      return timestamp.addingTimeInterval(Double(elapsedHours + 1) * 3_600 + 0.05)
    }
    return nextMidnight(after: date)
  }
}
