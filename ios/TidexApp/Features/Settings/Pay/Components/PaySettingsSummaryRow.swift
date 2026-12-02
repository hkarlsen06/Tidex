import SwiftUI

struct PaySettingsSummary {
  let currency: String

  func hourlyWage(_ snapshot: WageSnapshot) -> String {
    perHour(snapshot.hourly_wage)
  }

  func perHour(_ amount: Double) -> String {
    let number = CurrencyConfig.formatPlain(amount, includeDecimals: true)
    let money =
      CurrencyConfig.get(currency).display == .prefix
      ? "\(currency)\(number)" : "\(number) \(currency)"
    return "\(money)\(String(localized: .commonPerHourShort))"
  }

  func wageSource(_ snapshot: WageSnapshot) -> String {
    guard let level = snapshot.wage_level else {
      return String(localized: .settingsPayCurrentCustomRate)
    }
    return String(localized: .onboardingWageLevel(level))
  }

  func supplements(_ snapshot: WageSnapshot) -> String {
    String(localized: .settingsPayReviewRules(snapshot.supplements.rules.count))
  }

  func overtime(_ snapshot: WageSnapshot) -> String {
    guard let overtime = snapshot.overtime.runtimeEnabledConfig else {
      return String(localized: .settingsPayReviewOff)
    }
    return String(
      localized: .settingsPayReviewOvertimeRate(
        OvertimeRateText.percentRange(overtime.rules.map(\.percent)),
        duration(overtime.weeklyThresholdHours, unit: .hours)))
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
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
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

  init(verbatim title: String, value: String, subtitle: String? = nil, action: (() -> Void)? = nil) {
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
          Image(systemName: "chevron.right")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
        .padding(.horizontal, Spacing.md)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .combine)
    } else {
      HStack(spacing: Spacing.sm) { content }
        .padding(.horizontal, Spacing.md)
        .accessibilityElement(children: .combine)
    }
  }

  private var content: some View {
    HStack(spacing: Spacing.sm) {
      if dynamicTypeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          label
          valueText
        }
        Spacer(minLength: 0)
      } else {
        label
        Spacer(minLength: Spacing.sm)
        // A subtitle wraps before the value does.
        valueText
          .multilineTextAlignment(.trailing)
          .layoutPriority(subtitle == nil ? 0 : 1)
      }
    }
    .padding(.vertical, Spacing.xs)
    .frame(minHeight: 52)
  }

  private var label: some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      title
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
      if let subtitle {
        Text(subtitle)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
      }
    }
  }

  private var valueText: some View {
    Text(value)
      .font(.tidexBody)
      .foregroundStyle(Color.tidexTextSecondary)
      .monospacedDigit()
  }
}
