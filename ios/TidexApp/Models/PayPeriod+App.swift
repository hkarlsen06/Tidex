import Foundation

extension PayWindow {
  /// Payday moved back to the last valid banking day.
  var adjustedPayoutDate: Date {
    guard let parts = PayPeriodCalendar.components(payoutDate) else { return Date() }
    return PayrollDateAdjuster.adjustPayrollDate(
      payrollDay: parts.day, month: parts.month, year: parts.year)
  }
}

extension PayoutSchedule {
  init(job: Job?, fallbackPayrollDay: Int) {
    self.init(
      period: job?.pay_period ?? .calendarMonth,
      payrollDay: job?.payroll_day ?? fallbackPayrollDay,
      paydayHistory: job?.payday_history ?? []
    )
  }

  /// The first window not paid out by `today`. A payout moved early before a weekend or a
  /// holiday is already paid.
  func firstUnpaidWindow(today: String) -> PayWindow? {
    guard var first = window(containing: today) else { return nil }
    while let previous = previousWindow(before: first),
      previous.adjustedPayoutDate.toISODateString() >= today
    {
      first = previous
    }
    return first
  }

  /// Where a tax change starts by default. Tax follows the nominal payday, so starting the day
  /// after the last payout already received changes the next payout and none paid before.
  func taxChangeStart(today: String) -> String? {
    guard let first = firstUnpaidWindow(today: today),
      let received = previousWindow(before: first)
    else { return nil }
    return PayPeriodCalendar.adding(days: 1, to: received.payoutDate)
  }
}
