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

  /// The level, and the fixed supplement the wage beside it includes. A wage below the table
  /// shows how far below it is.
  func wageSource(_ snapshot: WageSnapshot) -> String {
    guard let level = snapshot.wage_level else {
      return String(localized: .settingsPayCurrentCustomRate)
    }
    let levelText = String(localized: .onboardingWageLevel(level))
    guard let addition = snapshot.wage_addition, addition != 0 else { return levelText }
    guard addition > 0 else { return "\(levelText) · −\(perHour(abs(addition)))" }
    return String(localized: .settingsPayCurrentWageWithAddition(levelText, perHour(addition)))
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

  /// The break, which shifts get it and where in the shift it is taken, as the engine deducts it.
  func breaks(_ snapshot: WageSnapshot) -> String {
    guard snapshot.effectiveBreakEnabled, snapshot.breakMethod != .none else {
      return String(localized: .settingsPayReviewOff)
    }
    let length = duration(Double(snapshot.effectiveBreakDeductionMinutes), unit: .minutes)
    let threshold = duration(snapshot.effectiveBreakThresholdHours, unit: .hours)
    switch snapshot.breakMethod {
    case .fixedOffset:
      guard let offset = snapshot.break_offset_minutes else {
        return String(localized: .settingsPayReviewBreakProportional(length, threshold))
      }
      return String(
        localized: .settingsPayReviewBreakFixedOffset(
          length, duration(Double(offset) / 60, unit: .hours), threshold))
    case .endOfShift:
      return String(localized: .settingsPayReviewBreakEndOfShift(length, threshold))
    case .baseOnly:
      return String(localized: .settingsPayReviewBreakBaseOnly(length, threshold))
    case .proportional, .none:
      return String(localized: .settingsPayReviewBreakProportional(length, threshold))
    }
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

  /// The subtitle sits under the title, so a one-line value stays level with the chevron.
  /// It wraps beside the value rather than pushing the value onto its own line.
  private var content: some View {
    TidexValueRow {
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        label
        if let subtitle {
          Text(subtitle)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextMuted)
            .monospacedDigit()
            .fixedSize(horizontal: false, vertical: true)
            .frame(minWidth: 0, idealWidth: 0, maxWidth: .infinity, alignment: .leading)
        }
      }
    } value: {
      valueText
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
