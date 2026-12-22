import Foundation

/// A payday edit made over the job's paydays as they are when it is saved.
typealias PaydayEdit = @Sendable (PayoutSchedule) -> PaydayTimeline

struct PaydayChangeDraft: Sendable {
  enum Mode: Equatable {
    case change
    case fix
  }

  struct PayoutGap: Equatable {
    enum Kind: Equatable {
      case twoPayouts
      case noPayout
    }

    let kind: Kind
    let month: String
    let lastBefore: PayWindow
    let firstAfter: PayWindow
  }

  private(set) var current: PaydayTimeline
  private(set) var periods: PayPeriodTimeline
  let windowOptions: [PayWindow]
  var mode: Mode = .change
  var newDay: Int
  var windowStart: String

  /// Editing a saved change corrects the payday for every pay period it covers.
  init(
    current: PaydayTimeline, periods: PayPeriodTimeline, today: String,
    editing change: PaydayTimeline.Change? = nil
  ) {
    self.current = current
    self.periods = periods
    let schedule = PayoutSchedule(
      periods: periods, payrollDay: current.payrollDay, paydayHistory: current.history)
    let options = Self.windowOptions(schedule: schedule, today: today)
    windowOptions = options.windows
    if let change {
      mode = .fix
      windowStart = change.firstWindowStart
      newDay = change.newDay
      return
    }
    windowStart = options.firstUnpaid?.start ?? today
    newDay =
      options.firstUnpaid.map { schedule.payrollDay(forWindowEnding: $0.end) }
      ?? current.payrollDay
  }

  var currentSchedule: PayoutSchedule {
    PayoutSchedule(periods: periods, payrollDay: current.payrollDay, paydayHistory: current.history)
  }

  var resultSchedule: PayoutSchedule {
    PayoutSchedule(periods: periods, payrollDay: result.payrollDay, paydayHistory: result.history)
  }

  var chosenWindow: PayWindow? {
    currentSchedule.window(containing: windowStart)
  }

  var dayInEffect: Int? {
    chosenWindow.map { currentSchedule.payrollDay(forWindowEnding: $0.end) }
  }

  var result: PaydayTimeline {
    guard let chosenWindow else { return current }
    switch mode {
    case .change:
      return current.changingPayday(
        to: newDay, fromFirstWindowOnOrAfter: chosenWindow.start, periods: periods)
    case .fix:
      return current.correctingPayday(to: newDay, forWindowEnding: chosenWindow.end)
    }
  }

  /// The change or correction, made again over newer paydays so the others stay. When the chosen
  /// window already has the new payday, the later paydays another device set stay too, except a
  /// later change this draft listed as replaced.
  var edit: PaydayEdit {
    { [self] schedule in
      var rebased = self
      rebased.current = PaydayTimeline(
        payrollDay: schedule.payrollDay, history: schedule.paydayHistory)
      rebased.periods = schedule.periods
      let saved = rebased.current.changes(periods: schedule.periods)
      let replacesSaved = replacedChanges.contains { replaced in
        saved.contains {
          $0.lastWindowEnd == replaced.lastWindowEnd && $0.newDay == replaced.newDay
        }
      }
      return replacesSaved || rebased.hasChanges ? rebased.result : rebased.current
    }
  }

  var hasChanges: Bool {
    if mode == .change, newDay == dayInEffect { return false }
    return result != current
  }

  var exceedsHistoryLimit: Bool {
    result.history.count > PaydayChange.historyLimit
  }

  var replacedChanges: [PaydayTimeline.Change] {
    guard mode == .change, hasChanges, let chosenWindow else { return [] }
    return current.changes(periods: periods).filter { $0.lastWindowEnd >= chosenWindow.start }
  }

  var fixedStretch: (from: String?, through: String?) {
    let history = current.history
    guard let chosenWindow else { return (nil, nil) }
    let index = history.firstIndex { $0.lastWindowEnd >= chosenWindow.end } ?? history.count
    let from =
      index > 0 ? PayPeriodCalendar.adding(days: 1, to: history[index - 1].lastWindowEnd) : nil
    return (from, index < history.count ? history[index].lastWindowEnd : nil)
  }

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

  static func gap(between lastBefore: PayWindow, and firstAfter: PayWindow) -> PayoutGap? {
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

  private static func windowOptions(schedule: PayoutSchedule, today: String)
    -> (windows: [PayWindow], firstUnpaid: PayWindow?)
  {
    guard let firstUnpaid = schedule.firstUnpaidWindow(today: today) else { return ([], nil) }
    var windows = [firstUnpaid]
    for _ in 0..<24 {
      guard let previous = schedule.previousWindow(before: windows[0]) else { break }
      windows.insert(previous, at: 0)
    }
    for _ in 0..<3 {
      guard let last = windows.last, let next = schedule.nextWindow(after: last) else { break }
      windows.append(next)
    }
    return (windows, firstUnpaid)
  }
}
