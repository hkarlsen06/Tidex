import SwiftUI

struct CurrentPayCard: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Binding var date: Date
  let snapshots: [WageSnapshot]
  let currency: String
  let schedule: PayoutSchedule
  let halfTaxMonth: Int?
  var today = Date()
  let onOpen: (PayChangeItem) -> Void

  private var context: PaySettingsContext {
    PaySettingsContext(
      workDate: date, snapshots: snapshots, schedule: schedule, halfTaxMonth: halfTaxMonth)
  }

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }

  private var isToday: Bool { Calendar.gregorianCurrent.isDate(date, inSameDayAs: today) }

  private var title: LocalizedStringResource {
    isToday
      ? .settingsPayCurrentTitle : .settingsPayCurrentTitleOnDate(PaydayText.date(date, now: today))
  }

  private var nextPayout: PayWindow? {
    schedule.firstUnpaidWindow(today: today.toISODateString())
  }

  var body: some View {
    let context = context
    PaySettingsSection(title: title) {
      if let snapshot = context.wageSnapshot {
        workRows(snapshot)
      }
      if context.taxSnapshot != nil {
        PaySettingsSummaryRow(
          title: .settingsPayEditorTaxTitle, value: summary.tax(on: context),
          subtitle: taxPayoutNote(context), action: { onOpen(.tax) }
        )
        .accessibilityIdentifier("pay-settings.review-tax")
        PaySettingsRowDivider()
      }
      if context.wageSnapshot == nil || context.taxSnapshot == nil {
        Text(.settingsPayReviewMissingSettings)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexWarning)
          .padding(Spacing.md)
        PaySettingsRowDivider()
      }
      paydayRow
      PaySettingsRowDivider()
      PaySettingsSummaryRow(
        title: .settingsPayPeriodTitle, value: schedule.period(on: date.toISODateString()).title,
        action: { onOpen(.payPeriod) }
      )
      .accessibilityIdentifier("pay-settings.current.pay-period")
      PaySettingsRowDivider()
      dateRow
    }
  }

  @ViewBuilder
  private func workRows(_ snapshot: WageSnapshot) -> some View {
    PaySettingsSummaryRow(
      title: .settingsPayReviewHourlyWage, value: summary.hourlyWage(snapshot),
      subtitle: summary.wageSource(snapshot), action: { onOpen(.wage) }
    )
    .accessibilityIdentifier("pay-settings.current.wage")
    PaySettingsRowDivider()
    PaySettingsSummaryRow(
      title: .settingsPayEditorSupplementsTitle, value: summary.supplements(snapshot),
      action: { onOpen(.supplements) }
    )
    .accessibilityIdentifier("pay-settings.current.supplements")
    PaySettingsRowDivider()
    PaySettingsSummaryRow(
      title: .settingsPayEditorOvertimeTitle, value: summary.overtime(snapshot),
      action: { onOpen(.overtime) }
    )
    .accessibilityIdentifier("pay-settings.current.overtime")
    PaySettingsRowDivider()
    PaySettingsSummaryRow(
      title: .settingsPayEditorBreakTitle, value: summary.breaks(snapshot),
      action: { onOpen(.breaks) }
    )
    .accessibilityIdentifier("pay-settings.current.breaks")
    PaySettingsRowDivider()
  }

  /// Tax follows the payout, so the card names the payout only when its tax differs from what
  /// the next payout gets.
  private func taxPayoutNote(_ context: PaySettingsContext) -> String? {
    guard let window = schedule.window(containing: context.workDate),
      let nextPayout, window.payoutDate != nextPayout.payoutDate,
      let nextDate = Date.fromISODateString(nextPayout.start)
    else { return nil }
    let next = PaySettingsContext(
      workDate: nextDate, snapshots: snapshots, schedule: schedule, halfTaxMonth: halfTaxMonth)
    guard summary.tax(on: next) != summary.tax(on: context) else { return nil }
    return String(
      localized: .settingsPayCurrentTaxForPayout(
        PaydayText.date(window.adjustedPayoutDate, now: today)))
  }

  /// Today the row says when the next payout comes. On another date it says when that date's
  /// work is paid.
  private var paydayRow: some View {
    let window = isToday ? nextPayout : schedule.window(containing: date.toISODateString())
    let payrollDay =
      window.map { schedule.payrollDay(forWindowEnding: $0.end) } ?? schedule.payrollDay
    let subtitle = window.map { window in
      let payout = PaydayText.date(window.adjustedPayoutDate, now: today)
      return isToday
        ? String(localized: .settingsPayCurrentNextPayout(payout))
        : String(
          localized: .settingsPayCurrentPayFor(PaydayText.date(date, now: today), payout))
    }
    return PaySettingsSummaryRow(
      title: .settingsPayCurrentPayday,
      value: schedule.period(on: date.toISODateString()).isBiweekly
        ? String(localized: .settingsPayPeriodBiweekly)
        : PaydayText.everyMonth(payrollDay),
      subtitle: subtitle,
      action: { onOpen(.payday) }
    )
    .accessibilityIdentifier("pay-settings.current.payday")
  }

  @ViewBuilder
  private var dateRow: some View {
    let picker = DatePicker(selection: $date, displayedComponents: .date) {
      Text(.settingsPayCurrentCheckDate)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
    }
    .datePickerStyle(.compact)
    .tint(.tidexBlueText)
    .accessibilityIdentifier("pay-settings.work-date")

    Group {
      if dynamicTypeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xs) {
          picker
          todayButton
        }
      } else {
        HStack(spacing: Spacing.sm) {
          picker
          todayButton
        }
      }
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.xs)
    .frame(minHeight: 52)
  }

  @ViewBuilder
  private var todayButton: some View {
    if !isToday {
      Button(String(localized: .commonToday)) {
        date = today
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .frame(minHeight: 44)
    }
  }
}
