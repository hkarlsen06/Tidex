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
  let onAddChange: () -> Void

  private var context: PaySettingsContext {
    PaySettingsContext(
      workDate: date, snapshots: snapshots, schedule: schedule, halfTaxMonth: halfTaxMonth)
  }

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }

  private var isToday: Bool { Calendar.gregorianCurrent.isDate(date, inSameDayAs: today) }

  private var nextPayout: PayWindow? {
    schedule.firstUnpaidWindow(today: today.toISODateString())
  }

  /// The date sits above the list as its header, since it picks what every row shows. The
  /// change button sits inside the card, under the rows it changes.
  var body: some View {
    let context = context
    VStack(alignment: .leading, spacing: Spacing.xs) {
      header
      VStack(alignment: .leading, spacing: 0) {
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
        addChangeButton
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Color.tidexSurfacePrimary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.xxl, style: .continuous))
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var addChangeButton: some View {
    Button(action: onAddChange) {
      Label(.settingsPayCurrentSomethingChanged, systemImage: "pencil")
        .font(.tidexButton)
        .foregroundStyle(Color.tidexTextOnBrand)
        .tidexActionLabel()
        .background(Color.tidexBlue, in: Capsule())
    }
    .buttonStyle(TidexPressStyle())
    .padding(.horizontal, Spacing.md)
    .padding(.top, Spacing.xs)
    .padding(.bottom, Spacing.md)
    .accessibilityIdentifier("pay-history.add-change")
    .accessibilityHint(Text(.settingsPayTimelineAddChangeHint))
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

  /// "Pay" with the date it shows, and a way back to today.
  @ViewBuilder
  private var header: some View {
    let title = Text(.settingsPayCurrentHeader)
      .font(.tidexLabelStrong)
      .foregroundStyle(Color.tidexTextSecondary)
      .accessibilityAddTraits(.isHeader)
    let picker = DatePicker(selection: $date, displayedComponents: .date) {
      Text(.settingsPayCurrentCheckDate)
    }
    .labelsHidden()
    .datePickerStyle(.compact)
    .tint(.tidexBlueText)
    .accessibilityIdentifier("pay-settings.work-date")

    Group {
      if dynamicTypeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xs) {
          title
          picker
          todayButton
        }
      } else {
        HStack(spacing: Spacing.sm) {
          title
          Spacer(minLength: Spacing.xs)
          todayButton
          picker
        }
      }
    }
    .padding(.leading, Spacing.md)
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
