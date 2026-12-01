import SwiftUI

/// The pay settings in effect on one date, today unless the user checks another. Each row
/// opens the editor for that setting, except a two-weekly payday, which the pay period sets.
struct CurrentPayCard: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Binding var date: Date
  let snapshots: [WageSnapshot]
  let currency: String
  let schedule: PayoutSchedule
  let halfTaxMonth: Int?
  let onEdit: (WageSnapshotEditorSection) -> Void
  let onEditPayday: () -> Void

  private var context: PaySettingsContext {
    PaySettingsContext(
      workDate: date, snapshots: snapshots, schedule: schedule, halfTaxMonth: halfTaxMonth)
  }

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }

  private var isToday: Bool { Calendar.gregorianCurrent.isDateInToday(date) }

  private var title: LocalizedStringResource {
    isToday ? .settingsPayCurrentTitle : .settingsPayCurrentTitleOnDate(Self.format(date))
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
          subtitle: String(localized: .settingsPayReviewTaxPayday(Self.format(context.taxDate))),
          action: { onEdit(.tax) }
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
      dateRow
    }
  }

  @ViewBuilder
  private func workRows(_ snapshot: WageSnapshot) -> some View {
    PaySettingsSummaryRow(
      title: .settingsPayReviewHourlyWage, value: summary.hourlyWage(snapshot),
      subtitle: summary.wageSource(snapshot), action: { onEdit(.wage) }
    )
    .accessibilityIdentifier("pay-settings.current.wage")
    PaySettingsRowDivider()
    PaySettingsSummaryRow(
      title: .settingsPayEditorSupplementsTitle, value: summary.supplements(snapshot),
      action: { onEdit(.supplements) }
    )
    .accessibilityIdentifier("pay-settings.current.supplements")
    PaySettingsRowDivider()
    PaySettingsSummaryRow(
      title: .settingsPayEditorOvertimeTitle, value: summary.overtime(snapshot),
      action: { onEdit(.overtime) }
    )
    .accessibilityIdentifier("pay-settings.current.overtime")
    PaySettingsRowDivider()
    PaySettingsSummaryRow(
      title: .settingsPayEditorBreakTitle, value: summary.breaks(snapshot),
      action: { onEdit(.breaks) }
    )
    .accessibilityIdentifier("pay-settings.current.breaks")
    PaySettingsRowDivider()
  }

  private var paydayRow: some View {
    let window = schedule.window(containing: date.toISODateString())
    let payrollDay =
      window.map { schedule.payrollDay(forWindowEnding: $0.end) } ?? schedule.payrollDay
    return PaySettingsSummaryRow(
      title: .settingsPayCurrentPayday,
      value: schedule.period.isBiweekly
        ? String(localized: .settingsPayPeriodBiweekly)
        : PayrollDayPickerRow.title(for: payrollDay),
      subtitle: window.map(\.adjustedPayoutDate).map {
        String(localized: .settingsPayCurrentPaidOn(Self.format($0)))
      },
      action: schedule.period.isBiweekly ? nil : onEditPayday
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
        date = Date()
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .frame(minHeight: 44)
    }
  }

  private static func format(_ date: Date) -> String {
    date.formatted(.dateTime.day().month(.wide).year().calendar(.gregorian))
  }

  private static func format(_ isoDate: String) -> String {
    Date.fromISODateString(isoDate).map { Self.format($0) } ?? isoDate
  }
}
