import Foundation

/// A job's payday over time: the paydays in `history` for earlier pay windows, then
/// `payrollDay` for every later one. Edits return a new timeline in canonical form, where no
/// two neighbouring stretches share a payday.
struct PaydayTimeline: Equatable, Sendable {
  let payrollDay: Int
  let history: [PaydayChange]

  /// One recorded change, for display.
  struct Change: Equatable, Sendable {
    /// First day of the first pay window paid on `newDay`.
    let effectiveFromWindowStart: String
    let oldDay: Int
    let newDay: Int
  }

  init(payrollDay: Int, history: [PaydayChange]) {
    self.payrollDay = payrollDay
    self.history = history
  }

  init(job: Job, fallbackPayrollDay: Int) {
    self.init(payrollDay: job.payroll_day ?? fallbackPayrollDay, history: job.payday_history)
  }

  var changes: [Change] {
    history.enumerated().compactMap { index, entry in
      guard let start = PayPeriodCalendar.adding(days: 1, to: entry.until) else { return nil }
      let next = index + 1 < history.count ? history[index + 1].payrollDay : payrollDay
      return Change(effectiveFromWindowStart: start, oldDay: entry.payrollDay, newDay: next)
    }
  }

  /// Windows starting on or after `firstWindowStart` are paid on `newDay`, including those
  /// an earlier or later change covered. Earlier windows keep their payday.
  func changingPayday(
    to newDay: Int, fromWindowStarting firstWindowStart: String, period: PayPeriod
  ) -> PaydayTimeline {
    let schedule = PayoutSchedule(period: period, payrollDay: payrollDay, paydayHistory: history)
    guard let window = schedule.window(containing: firstWindowStart) else { return self }
    // A date inside a window means the next window, since that one starts after it.
    let start =
      window.start == firstWindowStart
      ? window.start : PayPeriodCalendar.adding(days: 1, to: window.end)
    guard let start, let lastOldEnd = PayPeriodCalendar.adding(days: -1, to: start) else {
      return self
    }
    let kept = history.filter { $0.until < lastOldEnd }
    let boundary = PaydayChange(
      until: lastOldEnd, payrollDay: schedule.payrollDay(forWindowEnding: lastOldEnd))
    return Self.canonical(payrollDay: newDay, history: kept + [boundary])
  }

  /// Sets the payday of the stretch that pays the window ending `windowEnd`, as if it had
  /// always been `newDay`. Other stretches keep their paydays and dates.
  func correctingPayday(to newDay: Int, forWindowEnding windowEnd: String) -> PaydayTimeline {
    guard let index = history.firstIndex(where: { $0.until >= windowEnd }) else {
      return Self.canonical(payrollDay: newDay, history: history)
    }
    var corrected = history
    corrected[index] = PaydayChange(until: history[index].until, payrollDay: newDay)
    return Self.canonical(payrollDay: payrollDay, history: corrected)
  }

  /// Undoes the change after the entry ending `until`: the windows it moved go back to the
  /// payday before it. Unknown dates leave the timeline as it is.
  func removingChange(at until: String) -> PaydayTimeline {
    guard let index = history.firstIndex(where: { $0.until == until }) else { return self }
    let restored = history[index].payrollDay
    var remaining = history
    remaining.remove(at: index)
    if index < remaining.count {
      remaining[index] = PaydayChange(until: remaining[index].until, payrollDay: restored)
      return Self.canonical(payrollDay: payrollDay, history: remaining)
    }
    return Self.canonical(payrollDay: restored, history: remaining)
  }

  /// Undoes one of `changes`.
  func removing(_ change: Change) -> PaydayTimeline {
    PayPeriodCalendar.adding(days: -1, to: change.effectiveFromWindowStart)
      .map(removingChange(at:)) ?? self
  }

  /// The last work day that `change` sets the payday for, or nil when no later change follows.
  func lastDay(of change: Change) -> String? {
    changes.first { $0.effectiveFromWindowStart > change.effectiveFromWindowStart }
      .flatMap { PayPeriodCalendar.adding(days: -1, to: $0.effectiveFromWindowStart) }
  }

  /// Drops each entry whose payday the next stretch repeats, so every entry is a real change.
  private static func canonical(payrollDay: Int, history: [PaydayChange]) -> PaydayTimeline {
    let nextDays = history.dropFirst().map(\.payrollDay) + [payrollDay]
    let changes = zip(history, nextDays).filter { $0.payrollDay != $1 }.map(\.0)
    return PaydayTimeline(payrollDay: payrollDay, history: changes)
  }
}
