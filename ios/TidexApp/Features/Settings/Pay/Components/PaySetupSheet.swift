import SwiftUI

/// One part of a job's pay as it applies on a date, with a way to change it from today.
struct PaySetupSheet: View {
  let item: PayChangeItem
  let date: Date
  var today = Date()
  let snapshots: [WageSnapshot]
  let schedule: PayoutSchedule
  let currency: String
  let halfTaxMonth: Int?
  let onChange: () -> Void
  let onClose: () -> Void

  private var context: PaySettingsContext {
    PaySettingsContext(
      workDate: date, snapshots: snapshots, schedule: schedule, halfTaxMonth: halfTaxMonth)
  }

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }

  private var isToday: Bool { Calendar.gregorianCurrent.isDate(date, inSameDayAs: today) }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          content
          changeButton
        }
        .contentMargins(for: .container, edges: .horizontal)
        .padding(.vertical, Spacing.lg)
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(String(localized: item.title))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(String(localized: .commonDone), action: onClose)
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private var sectionTitle: LocalizedStringResource? {
    isToday ? nil : .settingsPayCurrentTitleOnDate(PaydayText.date(date, now: today))
  }

  @ViewBuilder
  private var content: some View {
    let context = context
    switch item {
    case .payday:
      payday
    case .payPeriod:
      payPeriod
    case .tax:
      if let snapshot = context.taxSnapshot {
        tax(snapshot, context: context)
      }
    default:
      if let snapshot = context.wageSnapshot {
        work(snapshot)
      }
    }
  }

  @ViewBuilder
  private func work(_ snapshot: WageSnapshot) -> some View {
    PaySettingsSection(title: sectionTitle) {
      switch item {
      case .supplements:
        supplements(snapshot)
      case .overtime:
        overtime(snapshot)
      case .breaks:
        PaySetupText(text: breaks(snapshot))
        PaySettingsRowDivider()
      default:
        PaySettingsSummaryRow(
          title: .settingsPayReviewHourlyWage, value: summary.hourlyWage(snapshot),
          subtitle: summary.wageSource(snapshot))
        PaySettingsRowDivider()
      }
      appliesRow(snapshot)
    }
  }

  @ViewBuilder
  private func supplements(_ snapshot: WageSnapshot) -> some View {
    let rules = snapshot.supplements.rules
    if rules.isEmpty {
      PaySetupText(text: String(localized: .settingsPayReviewRules(0)))
      PaySettingsRowDivider()
    }
    ForEach(rules.indices, id: \.self) { index in
      let rule = OnboardingSupplementRule(from: rules[index])
      PaySettingsSummaryRow(
        verbatim: rule.daysDescription,
        value: rule.valueDescription(locale: .appLocale, currency: currency),
        subtitle: rule.timeDescription)
      PaySettingsRowDivider()
    }
  }

  @ViewBuilder
  private func overtime(_ snapshot: WageSnapshot) -> some View {
    if let config = snapshot.overtime.runtimeEnabledConfig {
      let draft = WageEditorDraft(source: snapshot, canUseTariff: false)
      PaySetupText(
        text: String(
          localized: .settingsPayReviewOvertimeRate(
            OvertimeRateText.percentRange(config.rules.map(\.percent)),
            Measurement(value: config.weeklyThresholdHours, unit: UnitDuration.hours).formatted(
              .measurement(
                width: .abbreviated, usage: .asProvided,
                numberFormatStyle: .number.precision(.fractionLength(0...2))
              ).locale(.appLocale)))))
      ForEach(OvertimeRates.rows(draft.overtimeRules)) { row in
        PaySettingsRowDivider()
        OvertimeRowContent(
          title: row.rate.map(OvertimeRateText.title) ?? OvertimeRateText.days(row.rule.days),
          subtitle: row.rate.map(OvertimeRateText.subtitle)
            ?? "\(row.rule.from)\u{2013}\(row.rule.to)",
          percent: OvertimeRateText.percent(row.rule.percent),
          pay: summary.perHour(
            OvertimeRates.hourlyPay(
              percent: row.rule.percent, wage: draft.hourlyWage, config: draft.overtimeConfig))
        )
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.xs)
        .frame(minHeight: 52)
        .accessibilityElement(children: .combine)
      }
      PaySettingsRowDivider()
    } else {
      PaySetupText(text: String(localized: .settingsPayReviewOff))
      PaySettingsRowDivider()
    }
  }

  private func breaks(_ snapshot: WageSnapshot) -> String {
    guard snapshot.effectiveBreakEnabled, snapshot.breakMethod != .none else {
      return String(localized: .settingsPayReviewOff)
    }
    return String(
      localized: .settingsPayReviewBreakSummary(
        duration(Double(snapshot.effectiveBreakDeductionMinutes), unit: .minutes),
        duration(snapshot.effectiveBreakThresholdHours, unit: .hours)))
  }

  private func tax(_ snapshot: WageSnapshot, context: PaySettingsContext) -> some View {
    let payout = schedule.window(containing: context.workDate)
    return PaySettingsSection(title: sectionTitle) {
      PaySettingsSummaryRow(title: .settingsPayEditorTaxTitle, value: summary.tax(on: context))
      PaySettingsRowDivider()
      if snapshot.effectiveTaxEnabled {
        PaySettingsSummaryRow(
          title: .settingsPayGlobalHalfTaxMonth, value: halfTaxMonthName)
        PaySettingsRowDivider()
      }
      if let payout {
        PaySettingsSummaryRow(
          title: .settingsPaySetupPayout,
          value: PaydayText.date(payout.adjustedPayoutDate, now: today))
        PaySettingsRowDivider()
      }
      appliesRow(snapshot)
    }
  }

  private var halfTaxMonthName: String {
    switch halfTaxMonth {
    case 11: String(localized: .settingsPayGlobalHalfTaxMonthNovember)
    case 12: String(localized: .settingsPayGlobalHalfTaxMonthDecember)
    default: String(localized: .settingsPayGlobalHalfTaxMonthOff)
    }
  }

  @ViewBuilder
  private func appliesRow(_ snapshot: WageSnapshot) -> some View {
    let entries = WageTimelineProcessor.processSnapshots(
      snapshots, locale: .appLocale, currency: currency, today: today)
    if let entry = entries.first(where: { $0.id == snapshot.id }) {
      PaySettingsSummaryRow(title: .settingsPayEntryPeriod, value: entry.dateRange)
    }
  }

  private var payday: some View {
    let window =
      isToday
      ? schedule.firstUnpaidWindow(today: today.toISODateString())
      : schedule.window(containing: date.toISODateString())
    return PaySettingsSection(title: sectionTitle) {
      PaySettingsSummaryRow(
        title: .settingsPayCurrentPayday,
        value: schedule.period(on: date.toISODateString()).isBiweekly
          ? String(localized: .settingsPayPeriodBiweekly)
          : PaydayText.everyMonth(
            window.map { schedule.payrollDay(forWindowEnding: $0.end) } ?? schedule.payrollDay))
      if let window {
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: isToday ? .dashboardNextPayout : .settingsPaySetupPayout,
          value: PaydayText.date(window.adjustedPayoutDate, now: today))
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: .settingsPaySetupWork, value: PaydayText.work(window, now: today))
      }
    }
  }

  private var payPeriod: some View {
    let day = date.toISODateString()
    let window = schedule.window(containing: day)
    return PaySettingsSection(title: sectionTitle) {
      PaySettingsSummaryRow(title: .settingsPayPeriodTitle, value: schedule.period(on: day).title)
      if let window {
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: .settingsPaySetupWork, value: PaydayText.work(window, now: today))
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: .settingsPaySetupPayout,
          value: PaydayText.date(window.adjustedPayoutDate, now: today))
      }
    }
  }

  private var changeButton: some View {
    Button(action: onChange) {
      Text(.settingsPaySetupChange)
        .font(.tidexLabelStrong)
        .foregroundStyle(Color.tidexTextOnBrand)
        .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
        .background(Color.tidexBlue, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("pay-setup.change")
  }

  private func duration(_ value: Double, unit: UnitDuration) -> String {
    Measurement(value: value, unit: unit).formatted(
      .measurement(
        width: .abbreviated, usage: .asProvided,
        numberFormatStyle: .number.precision(.fractionLength(0...2))
      )
      .locale(.appLocale))
  }
}

/// A line of text in a setup section, as tall as a row.
private struct PaySetupText: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.tidexBody)
      .foregroundStyle(Color.tidexTextPrimary)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
  }
}
