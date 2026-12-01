import Foundation

struct PaydayTimeline: Equatable, Sendable {
  let payrollDay: Int
  let history: [PaydayChange]

  struct Change: Equatable, Sendable {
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
      guard let start = PayPeriodCalendar.adding(days: 1, to: entry.lastWindowEnd) else {
        return nil
      }
      let next = index + 1 < history.count ? history[index + 1].payrollDay : payrollDay
      return Change(effectiveFromWindowStart: start, oldDay: entry.payrollDay, newDay: next)
    }
  }

  func changingPayday(
    to newDay: Int, fromFirstWindowOnOrAfter firstWindowDate: String, period: PayPeriod
  ) -> PaydayTimeline {
    let schedule = PayoutSchedule(period: period, payrollDay: payrollDay, paydayHistory: history)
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
    return Self.canonical(payrollDay: newDay, history: kept + [boundary])
  }

  func correctingPayday(to newDay: Int, forWindowEnding windowEnd: String) -> PaydayTimeline {
    guard let index = history.firstIndex(where: { $0.lastWindowEnd >= windowEnd }) else {
      return Self.canonical(payrollDay: newDay, history: history)
    }
    var corrected = history
    corrected[index] = PaydayChange(lastWindowEnd: history[index].lastWindowEnd, payrollDay: newDay)
    return Self.canonical(payrollDay: payrollDay, history: corrected)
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
      return Self.canonical(payrollDay: payrollDay, history: remaining)
    }
    return Self.canonical(payrollDay: restored, history: remaining)
  }

  func removing(_ change: Change) -> PaydayTimeline {
    PayPeriodCalendar.adding(days: -1, to: change.effectiveFromWindowStart)
      .map(removingChange(endingAt:)) ?? self
  }

  func lastDay(of change: Change) -> String? {
    changes.first { $0.effectiveFromWindowStart > change.effectiveFromWindowStart }
      .flatMap { PayPeriodCalendar.adding(days: -1, to: $0.effectiveFromWindowStart) }
  }

  private static func canonical(payrollDay: Int, history: [PaydayChange]) -> PaydayTimeline {
    let nextDays = history.dropFirst().map(\.payrollDay) + [payrollDay]
    let changes = zip(history, nextDays).filter { $0.payrollDay != $1 }.map(\.0)
    return PaydayTimeline(payrollDay: payrollDay, history: changes)
  }
}
