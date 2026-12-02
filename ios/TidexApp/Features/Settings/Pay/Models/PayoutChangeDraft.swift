import Foundation

/// A new pay period and the end of the last pay period that keeps the old one.
struct NewPayPeriod: Equatable {
  /// Nil for a calendar month.
  let period: PayPeriod?
  let afterWindowEnding: String?
}

/// A payday change, a pay period change, or both, from one pay period on.
struct PayoutChangeDraft {
  let changesPayday: Bool
  let changesPeriod: Bool
  var payday: PaydayChangeDraft
  var period: PayPeriod
  /// The first pay period not yet paid, which a new change starts with unless the user picks
  /// another.
  let firstUnpaidStart: String?

  init(schedule: PayoutSchedule, today: String, items: Set<PayChangeItem>) {
    changesPayday = items.contains(.payday) && !schedule.period.isBiweekly
    changesPeriod = items.contains(.payPeriod)
    payday = PaydayChangeDraft(
      current: PaydayTimeline(payrollDay: schedule.payrollDay, history: schedule.paydayHistory),
      periods: schedule.periods, today: today)
    period = schedule.period
    firstUnpaidStart = payday.windowOptions.isEmpty ? nil : payday.windowStart
  }

  var isEmpty: Bool { !changesPayday && !changesPeriod }

  /// Two-weekly pay has its own paydays, so a new two-weekly period drops the payday change.
  var showsPayday: Bool { changesPayday && !period.isBiweekly }

  var paydayResult: PaydayTimeline? {
    showsPayday && payday.hasChanges ? payday.result : nil
  }

  var periodResult: NewPayPeriod? {
    guard changesPeriod, period != payday.periods.current else { return nil }
    return NewPayPeriod(
      period: period.isCalendarMonth ? nil : period,
      afterWindowEnding: payday.chosenWindow.flatMap {
        PayPeriodCalendar.adding(days: -1, to: $0.start)
      })
  }

  var hasChanges: Bool { paydayResult != nil || periodResult != nil }

  var exceedsHistoryLimit: Bool { paydayResult != nil && payday.exceedsHistoryLimit }

  var upcomingWindows: [PayWindow] {
    guard let firstUnpaidStart else { return [] }
    return payday.windowOptions.filter { $0.start >= firstUnpaidStart }
  }

  /// Most recent first.
  var earlierWindows: [PayWindow] {
    guard let firstUnpaidStart else { return payday.windowOptions.reversed() }
    return payday.windowOptions.filter { $0.start < firstUnpaidStart }.reversed()
  }

  /// The window as it is paid after the change.
  func paid(_ window: PayWindow) -> PayWindow {
    guard showsPayday else { return window }
    return PayoutSchedule(periods: payday.periods, payrollDay: payday.newDay, paydayHistory: [])
      .window(containing: window.start) ?? window
  }
}
