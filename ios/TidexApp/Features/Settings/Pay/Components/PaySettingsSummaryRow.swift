import SwiftUI

/// Short values for saved pay settings, as the current pay card and entry details show them.
struct PaySettingsSummary {
  let currency: String

  func hourlyWage(_ snapshot: WageSnapshot) -> String {
    let number = CurrencyConfig.formatPlain(snapshot.hourly_wage, includeDecimals: true)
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
      localized: .settingsPayReviewOvertimeShort(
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

  /// The entry's own tax percentage, before any half-tax month.
  func tax(_ snapshot: WageSnapshot) -> String {
    guard snapshot.effectiveTaxEnabled else { return String(localized: .settingsPayReviewOff) }
    return percent(snapshot.effectiveTaxPercentage)
  }

  /// The tax a payday uses, with half tax in the job's half-tax month.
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

  /// "30 min", "5,5 t": abbreviated units in the app locale.
  private func duration(_ value: Double, unit: UnitDuration) -> String {
    Measurement(value: value, unit: unit).formatted(
      .measurement(
        width: .abbreviated, usage: .asProvided,
        numberFormatStyle: .number.precision(.fractionLength(0...2))
      )
      .locale(.appLocale))
  }
}

/// One setting: its name and an optional note on the left, the value on the right. With an
/// action, the row is a button that opens the setting's editor.
struct PaySettingsSummaryRow: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let title: LocalizedStringResource
  let value: String
  var subtitle: String?
  var action: (() -> Void)?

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
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .combine)
    } else {
      HStack(spacing: Spacing.sm) { content }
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
        valueText
          .multilineTextAlignment(.trailing)
      }
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.xs)
    .frame(minHeight: 52)
  }

  private var label: some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      Text(title)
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
