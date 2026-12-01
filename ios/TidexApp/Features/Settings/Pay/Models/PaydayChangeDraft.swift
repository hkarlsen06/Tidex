import Foundation

/// The Change payday editor's choices for a monthly pay period, and the timeline that saving
/// them would store.
struct PaydayChangeDraft {
  enum Mode: Equatable {
    /// Windows from the chosen one on are paid on the new day.
    case change
    /// The stretch that pays the chosen window always had the new day.
    case fix
  }

  /// A month that a change leaves with two payouts or none, and the two payouts around it.
  struct PayoutGap: Equatable {
    enum Kind: Equatable {
      case twoPayouts
      case noPayout
    }

    let kind: Kind
    /// yyyy-MM-dd, the first day of that month.
    let month: String
    let lastBefore: PayWindow
    let firstAfter: PayWindow
  }

  let current: PaydayTimeline
  let period: PayPeriod
  /// Windows the user can start the change with, earliest first.
  let windowOptions: [PayWindow]
  var mode: Mode = .change
  var newDay: Int
  /// Start of the chosen window.
  var windowStart: String

  /// Defaults to the first window paid today or later, on the payday it has now.
  init(current: PaydayTimeline, period: PayPeriod, today: String) {
    self.current = current
    self.period = period
    let schedule = PayoutSchedule(
      period: period, payrollDay: current.payrollDay, paydayHistory: current.history)
    let options = Self.windowOptions(schedule: schedule, today: today)
    windowOptions = options.windows
    windowStart = options.firstUnpaid?.start ?? today
    newDay =
      options.firstUnpaid.map { schedule.payrollDay(forWindowEnding: $0.end) }
      ?? current.payrollDay
  }

  var currentSchedule: PayoutSchedule {
    PayoutSchedule(period: period, payrollDay: current.payrollDay, paydayHistory: current.history)
  }

  var resultSchedule: PayoutSchedule {
    PayoutSchedule(period: period, payrollDay: result.payrollDay, paydayHistory: result.history)
  }

  var chosenWindow: PayWindow? {
    currentSchedule.window(containing: windowStart)
  }

  /// The payday the chosen window has before this edit.
  var dayInEffect: Int? {
    chosenWindow.map { currentSchedule.payrollDay(forWindowEnding: $0.end) }
  }

  var result: PaydayTimeline {
    guard let chosenWindow else { return current }
    switch mode {
    case .change:
      return current.changingPayday(
        to: newDay, fromWindowStarting: chosenWindow.start, period: period)
    case .fix:
      return current.correctingPayday(to: newDay, forWindowEnding: chosenWindow.end)
    }
  }

  /// A change to the day the window already has would only drop later changes, which their
  /// own Remove action does on purpose.
  var hasChanges: Bool {
    if mode == .change, newDay == dayInEffect { return false }
    return result != current
  }

  var exceedsHistoryLimit: Bool {
    result.history.count > PaydayChange.historyLimit
  }

  /// Recorded changes after the chosen window that a new change replaces.
  var replacedChanges: [PaydayTimeline.Change] {
    guard mode == .change, hasChanges, let chosenWindow else { return [] }
    return current.changes.filter { $0.effectiveFromWindowStart > chosenWindow.start }
  }

  /// The windows a fix rewrites: from the first one, or every earlier window when nil, through
  /// the last one, or every later window when nil.
  var fixedStretch: (from: String?, through: String?) {
    let history = current.history
    guard let chosenWindow else { return (nil, nil) }
    let index = history.firstIndex { $0.until >= chosenWindow.end } ?? history.count
    let from = index > 0 ? PayPeriodCalendar.adding(days: 1, to: history[index - 1].until) : nil
    return (from, index < history.count ? history[index].until : nil)
  }

  /// Months around the edited stretch that would get two payouts or none.
  var payoutGaps: [PayoutGap] {
    guard hasChanges, let chosenWindow else { return [] }
    let starts: [String?] =
      switch mode {
      case .change: [chosenWindow.start]
      case .fix:
        [
          fixedStretch.from,
          fixedStretch.through.flatMap { PayPeriodCalendar.adding(days: 1, to: $0) },
        ]
      }
    let schedule = resultSchedule
    return starts.compactMap { start in
      guard let start, let firstAfter = schedule.window(containing: start),
        let lastBefore = schedule.previousWindow(before: firstAfter)
      else { return nil }
      return Self.gap(between: lastBefore, and: firstAfter)
    }
  }

  private static func gap(between lastBefore: PayWindow, and firstAfter: PayWindow) -> PayoutGap? {
    guard let before = PayPeriodCalendar.components(lastBefore.payoutDate),
      let after = PayPeriodCalendar.components(firstAfter.payoutDate)
    else { return nil }
    let monthsApart = (after.year - before.year) * 12 + after.month - before.month
    let month: (year: Int, month: Int)
    let kind: PayoutGap.Kind
    switch monthsApart {
    case 0:
      kind = .twoPayouts
      month = (before.year, before.month)
    case 2...:
      kind = .noPayout
      month = PayPeriodCalendar.nextYearMonth(from: (before.year, before.month))
    default:
      return nil
    }
    return PayoutGap(
      kind: kind, month: String(format: "%04d-%02d-01", month.year, month.month),
      lastBefore: lastBefore, firstAfter: firstAfter)
  }

  /// Six windows before the first unpaid one and three after it.
  private static func windowOptions(schedule: PayoutSchedule, today: String)
    -> (windows: [PayWindow], firstUnpaid: PayWindow?)
  {
    guard var firstUnpaid = schedule.window(containing: today) else { return ([], nil) }
    while let previous = schedule.previousWindow(before: firstUnpaid), previous.payoutDate >= today
    {
      firstUnpaid = previous
    }
    var windows = [firstUnpaid]
    for _ in 0..<6 {
      guard let previous = schedule.previousWindow(before: windows[0]) else { break }
      windows.insert(previous, at: 0)
    }
    for _ in 0..<3 {
      guard let last = windows.last,
        let nextStart = PayPeriodCalendar.adding(days: 1, to: last.end),
        let next = schedule.window(containing: nextStart)
      else { break }
      windows.append(next)
    }
    return (windows, firstUnpaid)
  }
}
