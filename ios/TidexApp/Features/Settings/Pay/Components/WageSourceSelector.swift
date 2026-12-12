import SwiftUI

// MARK: - Wage Source Selector

/// Toggle between tariff (preset rates) and custom wage
/// Shows appropriate input for each mode
struct WageSourceSelector: View {
  @Binding var usePreset: Bool
  @Binding var wageLevel: Int
  @Binding var customWage: Double
  let currency: String
  /// When false, only shows custom wage input (hides tariff toggle)
  /// Used when user's currency is not "kr" (Norwegian krone)
  var showTariffOption: Bool = true
  /// The matching tariff version, when it has been loaded.
  var tariffVersion: TariffVersion?  // swiftlint:disable:this explicit_acl
  /// Preserve a saved rate until the user explicitly selects a tariff rate.
  var savedTariffRate: Double?
  /// Optional content shown between selector buttons and the tariff/custom input list.
  var selectorFooterContent: AnyView?  // swiftlint:disable:this explicit_acl
  var selectorDetailsContent: AnyView?  // swiftlint:disable:this explicit_acl

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Offer loaded categories, or preserve only the existing saved wage.
  private var tariffLevels: [TariffLevel] {
    if let version = tariffVersion {
      return TariffLevel.from(tariffVersion: version)
    }
    if let savedTariffRate {
      return [
        TariffLevel(
          level: wageLevel, rate: savedTariffRate,
          label: String(localized: .settingsPayEditorCurrentWage))
      ]
    }
    return []
  }

  /// Get wage rate for a specific level
  private func wageRate(for level: Int) -> Double {
    if level == wageLevel, let savedTariffRate {
      return savedTariffRate
    }
    if let version = tariffVersion {
      return version.rate(forLevel: level) ?? 0
    }
    return 0
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      // Section header
      Text(.settingsPayEditorWageSource)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityAddTraits(.isHeader)

      // Toggle buttons: Tariff vs Custom (only show if tariff is available)
      if showTariffOption {
        WageSourceButtons(usesTariff: usePreset, tariffFirst: true) { usePreset = $0 }
      }

      if let selectorFooterContent {
        selectorFooterContent
      }

      // Content based on selection
      if usePreset, showTariffOption {
        tariffLevelPicker
          .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      } else {
        customWageSlider
          .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      }

      if !usePreset || !showTariffOption { currentWageDisplay }
      if let selectorDetailsContent { selectorDetailsContent }
    }
    .motionAnimation(.feedback, value: usePreset, reduceMotion: reduceMotion)
    .sensoryFeedback(.selection, trigger: usePreset)
    .sensoryFeedback(.selection, trigger: wageLevel)
  }

  // MARK: - Tariff Level Picker

  @ViewBuilder
  private var tariffLevelPicker: some View {
    if !tariffLevels.isEmpty {
      TariffCategorySelector(
        levels: tariffLevels.map {
          TariffLevel(level: $0.level, rate: wageRate(for: $0.level), label: $0.label)
        }, selectedLevel: $wageLevel)
    }
  }

  // MARK: - Custom Wage Slider

  @ViewBuilder
  private var customWageSlider: some View {
    OnboardingRateSlider(
      value: $customWage,
      currency: currency,
      style: .full
    )
  }

  // MARK: - Current Wage Display

  @ViewBuilder
  private var currentWageDisplay: some View {
    let currentWage =
      (usePreset && showTariffOption)
      ? wageRate(for: wageLevel)
      : customWage

    TidexValueRow {
      Text(.settingsPayEditorCurrentWage)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    } value: {
      Text(formatWage(currentWage))
        .font(.tidexButton)
        .foregroundStyle(Color.tidexTextPrimary)
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("pay-settings.hourly-wage")
    .padding(Spacing.sm)
    .background(Color.tidexBrandPrimary.opacity(0.08))
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
  }

  private func formatWage(_ wage: Double) -> String {
    let formatted = CurrencyConfig.formatPlain(wage, includeDecimals: true)
    let currencyConfig = CurrencyConfig.get(currency)
    let perHour = String(localized: .commonPerHourShort)

    switch currencyConfig.display {
    case .prefix:
      return "\(currency)\(formatted)\(perHour)"

    case .suffix:
      return "\(formatted) \(currency)\(perHour)"
    }
  }
}
