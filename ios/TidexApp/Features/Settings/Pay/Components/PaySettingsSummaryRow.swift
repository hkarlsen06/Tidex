import SwiftUI

struct PaySettingsSummary {
  let currency: String

  func hourlyWage(_ snapshot: WageSnapshot) -> String {
    perHour(snapshot.hourly_wage)
  }

  func perHour(_ amount: Double) -> String {
    "\(self.amount(amount))\(String(localized: .commonPerHourShort))"
  }

  /// An amount with the currency on the side it belongs.
  func amount(_ amount: Double) -> String {
    let number = CurrencyConfig.formatPlain(amount, includeDecimals: true)
    return CurrencyConfig.get(currency).display == .prefix
      ? "\(currency)\(number)" : "\(number) \(currency)"
  }

  /// The level, and how far the user's wage is from the table when it differs.
  func wageSource(_ snapshot: WageSnapshot) -> String {
    guard let level = snapshot.wage_level else {
      return String(localized: .settingsPayCurrentCustomRate)
    }
    let levelText = String(localized: .onboardingWageLevel(level))
    guard let addition = snapshot.wage_addition, addition != 0 else { return levelText }
    return "\(levelText) · \(addition > 0 ? "+" : "−")\(amount(abs(addition)))"
  }

  func supplements(_ snapshot: WageSnapshot) -> String {
    String(
      localized: .settingsPayReviewRules(SupplementRate.rows(snapshot.supplements.rules).count))
  }

  func overtime(_ snapshot: WageSnapshot) -> String {
    guard let overtime = snapshot.overtime.runtimeEnabledConfig else {
      return String(localized: .settingsPayReviewOff)
    }
    return overtimeRate(overtime)
  }

  /// The extra pay and the limits that start it, with the daily one when the entry has it.
  func overtimeRate(_ overtime: OvertimeConfig) -> String {
    let percent = OvertimeRateText.percentRange(overtime.rules.map(\.percent))
    let week = duration(overtime.weeklyThresholdHours, unit: .hours)
    guard let daily = overtime.dailyThresholdHours else {
      return String(localized: .settingsPayReviewOvertimeRate(percent, week))
    }
    return String(
      localized: .settingsPayReviewOvertimeRateDaily(percent, week, duration(daily, unit: .hours)))
  }

  func breaks(_ snapshot: WageSnapshot) -> String {
    guard snapshot.effectiveBreakEnabled, snapshot.breakMethod != .none else {
      return String(localized: .settingsPayReviewOff)
    }
    return String(
      localized: .settingsPayReviewBreakShort(
        duration(Double(snapshot.effectiveBreakDeductionMinutes), unit: .minutes),
        duration(snapshot.effectiveBreakThresholdHours, unit: .hours)
      ))
  }

  func tax(_ snapshot: WageSnapshot) -> String {
    guard snapshot.effectiveTaxEnabled else { return String(localized: .settingsPayReviewOff) }
    return percent(snapshot.effectiveTaxPercentage)
  }

  func tax(on context: PaySettingsContext) -> String {
    guard let snapshot = context.taxSnapshot, snapshot.effectiveTaxEnabled else {
      return String(localized: .settingsPayReviewOff)
    }
    let rate = percent(context.effectiveTaxPercentage)
    return context.appliesHalfTax ? String(localized: .settingsPayReviewTaxRateHalf(rate)) : rate
  }

  private func percent(_ value: Double) -> String {
    (value / 100).formatted(.percent.precision(.fractionLength(0...2)).locale(.appLocale))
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

struct PaySettingsSummaryRow: View {
  let title: Text
  let value: String
  var subtitle: String?
  var action: (() -> Void)?

  init(
    title: LocalizedStringResource, value: String, subtitle: String? = nil,
    action: (() -> Void)? = nil
  ) {
    self.init(title: Text(title), value: value, subtitle: subtitle, action: action)
  }

  init(verbatim title: String, value: String, subtitle: String? = nil, action: (() -> Void)? = nil)
  {
    self.init(title: Text(verbatim: title), value: value, subtitle: subtitle, action: action)
  }

  private init(title: Text, value: String, subtitle: String?, action: (() -> Void)?) {
    self.title = title
    self.value = value
    self.subtitle = subtitle
    self.action = action
  }

  var body: some View {
    if let action {
      Button(action: action) {
        HStack(spacing: Spacing.sm) {
          content
          Image(systemName: "chevron.forward")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
        .padding(.horizontal, Spacing.md)
        .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .accessibilityElement(children: .combine)
    } else {
      HStack(spacing: Spacing.sm) { content }
        .padding(.horizontal, Spacing.md)
        .accessibilityElement(children: .combine)
    }
  }

  private var content: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      TidexValueRow {
        label
      } value: {
        valueText
      }
      if let subtitle {
        Text(subtitle)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
          .monospacedDigit()
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .padding(.vertical, Spacing.xs)
    .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
  }

  private var label: some View {
    title
      .font(.tidexBody)
      .foregroundStyle(Color.tidexTextPrimary)
  }

  private var valueText: some View {
    Text(value)
      .font(.tidexBodyMedium)
      .foregroundStyle(Color.tidexTextSecondary)
  }
}
