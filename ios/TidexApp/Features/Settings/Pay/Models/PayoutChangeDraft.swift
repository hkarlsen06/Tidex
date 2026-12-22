import Foundation

/// A new pay period and the end of the last pay period that keeps the old one.
struct NewPayPeriod: Equatable {
  let period: PayPeriod
  let afterWindowEnding: String?
}

/// A payday change, a pay period change, or both, from one pay period on.
struct PayoutChangeDraft {
  let changesPayday: Bool
  let changesPeriod: Bool
  var payday: PaydayChangeDraft
  /// The pay period from the chosen pay period on. It follows the period in effect there until
  /// the user picks another.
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
    firstUnpaidStart = payday.windowOptions.isEmpty ? nil : payday.windowStart
    period = schedule.period(on: payday.windowStart)
  }

  var isEmpty: Bool { !changesPayday && !changesPeriod }

  var periodInEffect: PayPeriod {
    payday.currentSchedule.period(on: payday.windowStart)
  }

  mutating func choose(_ window: PayWindow) {
    let followsWindow = period == periodInEffect
    payday.windowStart = window.start
    if followsWindow { period = periodInEffect }
  }

  /// Two-weekly pay has its own paydays, so a new two-weekly period drops the payday change.
  var showsPayday: Bool { changesPayday && !period.isBiweekly }

  var paydayResult: PaydayTimeline? {
    showsPayday && payday.hasChanges ? payday.result : nil
  }

  var paydayEdit: PaydayEdit? { paydayResult == nil ? nil : payday.edit }

  var periodResult: NewPayPeriod? {
    guard changesPeriod, period != periodInEffect else { return nil }
    return NewPayPeriod(
      period: period,
      afterWindowEnding: payday.chosenWindow.flatMap {
        PayPeriodCalendar.adding(days: -1, to: $0.start)
      })
  }

  var hasChanges: Bool { paydayResult != nil || periodResult != nil }

  var exceedsPaydayLimit: Bool { paydayResult != nil && payday.exceedsHistoryLimit }

  var exceedsPeriodLimit: Bool { periodResult != nil && resultSchedule.periods.exceedsHistoryLimit }

  var exceedsHistoryLimit: Bool { exceedsPaydayLimit || exceedsPeriodLimit }

  /// The payday and pay periods as they are after saving.
  var resultSchedule: PayoutSchedule {
    let timeline = paydayResult ?? payday.current
    let periods =
      periodResult.map {
        payday.periods.changingPayPeriod(to: $0.period, afterWindowEnding: $0.afterWindowEnding)
      } ?? payday.periods
    return PayoutSchedule(
      periods: periods, payrollDay: timeline.payrollDay, paydayHistory: timeline.history)
  }

  /// The first pay period paid under the change when it starts with `window`. A new pay period
  /// starts on the window's first day and ends where the new period's own pay period ends.
  func firstWindow(startingWith window: PayWindow) -> PayWindow {
    var draft = self
    draft.choose(window)
    return draft.resultSchedule.window(containing: window.start) ?? window
  }

  /// A whole pay period under the new period. The first one after the change is usually cut short.
  var periodExample: PayWindow? {
    let schedule = resultSchedule
    guard let start = payday.chosenWindow?.start, let first = schedule.window(containing: start)
    else { return nil }
    return schedule.nextWindow(after: first)
  }

  var payoutGaps: [PaydayChangeDraft.PayoutGap] {
    guard hasChanges, let start = payday.chosenWindow?.start else { return [] }
    let schedule = resultSchedule
    guard let firstAfter = schedule.window(containing: start),
      let lastBefore = schedule.previousWindow(before: firstAfter),
      let gap = PaydayChangeDraft.gap(between: lastBefore, and: firstAfter)
    else { return [] }
    return [gap]
  }

  var upcomingWindows: [PayWindow] {
    guard let firstUnpaidStart else { return [] }
    return payday.windowOptions.filter { $0.start >= firstUnpaidStart }
  }

  /// Most recent first.
  var earlierWindows: [PayWindow] {
    guard let firstUnpaidStart else { return payday.windowOptions.reversed() }
    return payday.windowOptions.filter { $0.start < firstUnpaidStart }.reversed()
  }
}
