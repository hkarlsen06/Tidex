import Foundation

extension PayWindow {
  /// Payday moved back to the last valid banking day.
  var adjustedPayoutDate: Date {
    guard let parts = PayPeriodCalendar.components(payoutDate) else { return Date() }
    return PayrollDateAdjuster.adjustPayrollDate(
      payrollDay: parts.day, month: parts.month, year: parts.year)
  }
}

extension PayPeriodTimeline {
  init(job: Job?) {
    self.init(
      current: job?.pay_period ?? .calendarMonth, history: job?.pay_period_history ?? [])
  }
}

extension PayoutSchedule {
  init(job: Job?, fallbackPayrollDay: Int) {
    self.init(
      periods: PayPeriodTimeline(job: job),
      payrollDay: job?.payroll_day ?? fallbackPayrollDay,
      paydayHistory: job?.payday_history ?? []
    )
  }

  /// The pay period a worked day is paid under.
  func period(on dateISO: String) -> PayPeriod {
    periods.stretch(containing: dateISO).period
  }

  /// The first window not paid out by `today`. A payout moved early before a weekend or a
  /// holiday is already paid.
  func firstUnpaidWindow(today: String) -> PayWindow? {
    guard var first = window(containing: today) else { return nil }
    while first.adjustedPayoutDate.toISODateString() < today, let next = nextWindow(after: first) {
      first = next
    }
    while let previous = previousWindow(before: first),
      previous.adjustedPayoutDate.toISODateString() >= today
    {
      first = previous
    }
    return first
  }

  /// Where a tax change starts by default: today, or the day after the nominal payday of a
  /// payout already received early, so the change never reaches a payout already paid.
  func taxChangeStart(today: String) -> String {
    guard let first = firstUnpaidWindow(today: today),
      let received = previousWindow(before: first),
      let dayAfter = PayPeriodCalendar.adding(days: 1, to: received.payoutDate)
    else { return today }
    return max(today, dayAfter)
  }
}
