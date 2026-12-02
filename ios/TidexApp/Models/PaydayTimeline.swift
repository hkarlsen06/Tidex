import Foundation

struct PaydayTimeline: Equatable, Sendable {
  let payrollDay: Int
  let history: [PaydayChange]

  struct Change: Equatable, Sendable {
    /// The end of the last window paid on `oldDay`. Identifies the change in the history.
    let lastWindowEnd: String
    /// The start of the first window paid on `newDay`, in the job's pay periods.
    let firstWindowStart: String
    let oldDay: Int
    let newDay: Int
  }

  /// Drops entries that keep the payday of the stretch after them. Old builds, the assistant
  /// and the settings mirror can write a payday equal to the last entry's.
  init(payrollDay: Int, history: [PaydayChange]) {
    let nextDays = history.dropFirst().map(\.payrollDay) + [payrollDay]
    self.payrollDay = payrollDay
    self.history = zip(history, nextDays).filter { $0.payrollDay != $1 }.map(\.0)
  }

  init(job: Job, fallbackPayrollDay: Int) {
    self.init(payrollDay: job.payroll_day ?? fallbackPayrollDay, history: job.payday_history)
  }

  /// The history was recorded in whatever pay period the job had then, so each change starts
  /// with the first window of the job's periods that ends after its last old window.
  func changes(periods: PayPeriodTimeline) -> [Change] {
    let schedule = PayoutSchedule(periods: periods, payrollDay: payrollDay, paydayHistory: history)
    let nextDays = history.dropFirst().map(\.payrollDay) + [payrollDay]
    return zip(history, nextDays).compactMap { entry, next in
      guard let window = schedule.window(containing: entry.lastWindowEnd),
        let first = window.end > entry.lastWindowEnd ? window : schedule.nextWindow(after: window)
      else { return nil }
      return Change(
        lastWindowEnd: entry.lastWindowEnd, firstWindowStart: first.start,
        oldDay: entry.payrollDay, newDay: next)
    }
  }

  func changingPayday(
    to newDay: Int, fromFirstWindowOnOrAfter firstWindowDate: String, periods: PayPeriodTimeline
  ) -> PaydayTimeline {
    let schedule = PayoutSchedule(periods: periods, payrollDay: payrollDay, paydayHistory: history)
    guard let window = schedule.window(containing: firstWindowDate) else { return self }
    let start =
      window.start == firstWindowDate
      ? window.start : PayPeriodCalendar.adding(days: 1, to: window.end)
    guard let start, let lastOldEnd = PayPeriodCalendar.adding(days: -1, to: start) else {
      return self
    }
    let kept = history.filter { $0.lastWindowEnd < lastOldEnd }
    let boundary = PaydayChange(
      lastWindowEnd: lastOldEnd, payrollDay: schedule.payrollDay(forWindowEnding: lastOldEnd))
    return PaydayTimeline(payrollDay: newDay, history: kept + [boundary])
  }

  func correctingPayday(to newDay: Int, forWindowEnding windowEnd: String) -> PaydayTimeline {
    guard let index = history.firstIndex(where: { $0.lastWindowEnd >= windowEnd }) else {
      return PaydayTimeline(payrollDay: newDay, history: history)
    }
    var corrected = history
    corrected[index] = PaydayChange(lastWindowEnd: history[index].lastWindowEnd, payrollDay: newDay)
    return PaydayTimeline(payrollDay: payrollDay, history: corrected)
  }

  func removingChange(endingAt lastWindowEnd: String) -> PaydayTimeline {
    guard let index = history.firstIndex(where: { $0.lastWindowEnd == lastWindowEnd }) else {
      return self
    }
    let restored = history[index].payrollDay
    var remaining = history
    remaining.remove(at: index)
    if index < remaining.count {
      remaining[index] = PaydayChange(
        lastWindowEnd: remaining[index].lastWindowEnd, payrollDay: restored)
      return PaydayTimeline(payrollDay: payrollDay, history: remaining)
    }
    return PaydayTimeline(payrollDay: restored, history: remaining)
  }

  func removing(_ change: Change) -> PaydayTimeline {
    removingChange(endingAt: change.lastWindowEnd)
  }

  /// The day before the next change's first window, or nil when the change is the latest.
  func lastDay(of change: Change, periods: PayPeriodTimeline) -> String? {
    changes(periods: periods).first { $0.lastWindowEnd > change.lastWindowEnd }
      .flatMap { PayPeriodCalendar.adding(days: -1, to: $0.firstWindowStart) }
  }
}
