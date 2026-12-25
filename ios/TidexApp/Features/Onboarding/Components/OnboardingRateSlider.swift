import SwiftUI

enum HourlyRateInputFormatter {
  static func display(_ amount: Double) -> String {
    let formatter = NumberFormatter()
    formatter.numberStyle = .decimal
    formatter.minimumFractionDigits = 0
    formatter.maximumFractionDigits = 2
    formatter.locale = .appLocale
    return formatter.string(from: NSNumber(value: amount)) ?? "\(amount)"
  }

  static func parse(_ text: String) -> Double? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }

    let compact =
      trimmed
      .replacingOccurrences(of: "\u{00a0}", with: "")
      .replacingOccurrences(of: " ", with: "")

    let lastComma = compact.lastIndex(of: ",")
    let lastPeriod = compact.lastIndex(of: ".")
    let normalized: String
    if let lastComma, let lastPeriod {
      if lastComma > lastPeriod {
        normalized =
          compact
          .replacingOccurrences(of: ".", with: "")
          .replacingOccurrences(of: ",", with: ".")
      } else {
        normalized = compact.replacingOccurrences(of: ",", with: "")
      }
    } else if lastComma != nil {
      normalized =
        isSingleGroupingSeparator(",", in: compact)
        ? compact.replacingOccurrences(of: ",", with: "")
        : compact.replacingOccurrences(of: ",", with: ".")
    } else if lastPeriod != nil, isSingleGroupingSeparator(".", in: compact) {
      normalized = compact.replacingOccurrences(of: ".", with: "")
    } else {
      normalized = compact
    }

    if let parsed = Double(normalized) {
      return parsed
    }

    for locale in [Locale.current, Locale(identifier: "nb_NO"), Locale(identifier: "en_US_POSIX")] {
      let formatter = NumberFormatter()
      formatter.numberStyle = .decimal
      formatter.locale = locale
      if let number = formatter.number(from: trimmed) {
        return number.doubleValue
      }
    }

    return nil
  }

  static func roundedToCents(_ amount: Double) -> Double {
    (amount * 100).rounded() / 100
  }

  private static func isSingleGroupingSeparator(_ separator: Character, in text: String) -> Bool {
    let parts = text.split(separator: separator, omittingEmptySubsequences: false)
    guard parts.count == 2 else { return false }
    guard parts[0].count >= 1, parts[1].count == 3 else { return false }
    return parts.allSatisfy { part in
      part.allSatisfy(\.isNumber)
    }
  }
}

/// Hourly rate entry shared by onboarding and the pay editor.
struct OnboardingRateSlider: View {  // swiftlint:disable:this explicit_acl explicit_top_level_acl
  @Binding var value: Double
  var currency: String?  // Optional currency override (uses locale default if nil) // swiftlint:disable:this explicit_acl line_length type_contents_order
  let style: Style

  @State private var showingCustomInput = false
  @State private var inputText = ""
  @FocusState private var isInputFocused: Bool
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric(relativeTo: .title) private var fullInputWidth: CGFloat = 148

  enum Style {
    case full
    case payEditor
  }

  var body: some View {
    switch style {
    case .full:
      fullLayout

    case .payEditor:
      rateControls
    }
  }

  // MARK: - Currency-Aware Configuration

  /// Get the effective currency config (from parameter or locale default)
  private var currencyConfig: CurrencyOption {
    if let currency {
      return CurrencyConfig.get(currency)
    }
    return Locale.current.isNorwegian ? CurrencyConfig.defaultCurrency : CurrencyConfig.get("$")
  }

  /// Whether currency symbol should appear before the amount
  private var isCurrencyPrefix: Bool {
    currencyConfig.display == .prefix
  }

  /// Get the wage range tier for the current currency
  private var wageRangeTier: WageRangeTier {
    currencyConfig.wageRangeTier
  }

  /// Wage ranges based on currency tier (not locale)
  /// This ensures appropriate slider ranges for each currency's typical hourly wages
  private var minValue: Double {
    wageRangeTier.minValue
  }

  private var maxValue: Double {
    wageRangeTier.maxValue
  }

  private var currencySymbol: String {
    currencyConfig.value
  }

  // MARK: - Full Layout (with label and helper)

  @ViewBuilder
  private var fullLayout: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      // Label
      Text(.onboardingPersonalizeWageLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      rateControls
        .padding(Spacing.md)
        .background(Color.tidexSurfaceSecondary)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))

      // Helper text
      Text(.onboardingPersonalizeWageHelper)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextMuted)
    }
  }

  private var rateControls: some View {
    VStack(spacing: style == .payEditor ? Spacing.xs : Spacing.md) {
      fullValueRow
      sliderControl
      minMaxLabels
    }
  }

  private var fullValueRow: some View {
    let amount = tappableValue
    return ZStack(alignment: .leading) {
      // Keep the readout's height while editing so the slider stays in place.
      ViewThatFits(in: .horizontal) {
        inlineRate(amount, showsTitle: true)
        inlineRate(amount, showsTitle: false)
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          amount
          HStack(spacing: Spacing.xs) {
            perHour
            Spacer(minLength: 0)
            typeRateButton(showsTitle: false)
          }
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      .opacity(showingCustomInput ? 0 : 1)
      .allowsHitTesting(!showingCustomInput)
      .accessibilityHidden(showingCustomInput)

      if showingCustomInput {
        customInputField
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func inlineRate(_ amount: some View, showsTitle: Bool) -> some View {
    HStack(spacing: Spacing.xs) {
      amount
      perHour
      Spacer(minLength: 0)
      typeRateButton(showsTitle: showsTitle)
    }
  }

  private var perHour: some View {
    Text(.commonPerHour)
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextMuted)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityHidden(true)
  }

  // MARK: - Shared Components

  private struct RateText {
    let number: String
    let withCurrency: String

    var spoken: String { "\(withCurrency) \(String(localized: .commonPerHour))" }
  }

  private var displayedRate: RateText {
    let number = formatValueWithDecimals(value)
    let rate = isCurrencyPrefix ? "\(currencySymbol)\(number)" : "\(number) \(currencySymbol)"
    return RateText(number: number, withCurrency: rate)
  }

  @ViewBuilder
  private var sliderControl: some View {
    Slider(
      value: $value,
      in: minValue...maxValue,
      step: 1,
      onEditingChanged: { isEditing in
        if isEditing {
          Haptics.play(.light)
        }
      }
    )
    .tint(.tidexBlue)
    .accessibilityLabel(Text(.onboardingSliderLabel))
    .accessibilityValue(Text(displayedRate.spoken))
  }

  @ViewBuilder
  private var minMaxLabels: some View {
    HStack {
      Text(formatCurrencyLabel(minValue))
        .font(.tidexCaptionRegular)
        .foregroundStyle(Color.tidexTextMuted)

      Spacer()

      Text(formatCurrencyLabel(maxValue))
        .font(.tidexCaptionRegular)
        .foregroundStyle(Color.tidexTextMuted)
        .multilineTextAlignment(.trailing)
    }
    .monospacedDigit()
    .fixedSize(horizontal: false, vertical: true)
  }

  /// Format just the number (for inline display where currency symbol is separate)
  private func formatValue(_ amount: Double) -> String {
    amount.formatted(.number.precision(.fractionLength(0)).locale(.appLocale))
  }

  /// Format with currency for min/max labels
  /// Uses prefix/suffix based on currency config
  private func formatCurrencyLabel(_ amount: Double) -> String {
    let number = formatValue(amount)
    if isCurrencyPrefix {
      return "\(currencySymbol)\(number)"
    }
    return "\(number) \(currencySymbol)"
  }

  /// Format value for display, preserving manually entered decimal rates.
  private func formatValueWithDecimals(_ amount: Double) -> String {
    HourlyRateInputFormatter.display(amount)
  }

  // MARK: - Tappable Value Views

  /// The amount is tappable too, but nothing shows that, so this says it in words.
  private func typeRateButton(showsTitle: Bool) -> some View {
    Button(action: beginTypingRate) {
      Label {
        Text(.onboardingWageTypeRate)
          .lineLimit(1)
      } icon: {
        Image(systemName: "keyboard")
      }
      .labelStyle(TypeRateLabelStyle(showsTitle: showsTitle))
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .padding(.horizontal, Spacing.sm)
      .frame(minHeight: 44)
      .background(Color.tidexBlue.opacity(0.08), in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(TidexPressStyle())
    .fixedSize()
    .accessibilityLabel(Text(.onboardingWageTypeRate))
    .accessibilityIdentifier("wage.type-rate")
  }

  private func beginTypingRate() {
    Haptics.play(.light)
    inputText = formatValueWithDecimals(value)
    showingCustomInput = true
  }

  private var tappableValue: some View {
    let rate = displayedRate
    let label = rate.withCurrency
    return Button(action: beginTypingRate) {
      Text(verbatim: label)
        .font(.title.weight(.semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .foregroundStyle(Color.tidexBlueText)
        .contentTransition(reduceMotion ? .identity : .numericText())
        .payNumberLabel()
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(
      Text(verbatim: "\(String(localized: .onboardingSliderLabel)), \(rate.spoken)")
    )
    .accessibilityInputLabels([rate.number, label])
  }

  private var customInputField: some View {
    TextField("", text: $inputText)
      .font(.title.weight(.semibold))
      .foregroundStyle(Color.tidexBlueText)
      .keyboardType(.decimalPad)
      .multilineTextAlignment(.leading)
      .focused($isInputFocused)
      .onAppear { isInputFocused = true }
      .accessibilityLabel(Text(.onboardingSliderLabel))
      .frame(maxWidth: fullInputWidth)
      .payNumberField(isFocused: isInputFocused)
      .onSubmit { applyCustomValue() }
      // The decimal pad has no return key, so a Save tapped while typing must find the wage here.
      .onChange(of: inputText) { useTypedValue() }
      .onChange(of: isInputFocused) { _, focused in
        if !focused { applyCustomValue() }
      }
  }

  private func useTypedValue() {
    guard let parsed = HourlyRateInputFormatter.parse(inputText) else { return }
    // Allow any positive value 0-10000 when manually entered (not limited by slider range).
    let clamped = min(max(parsed, 0), 10_000)  // swiftlint:disable:this explicit_type_interface no_magic_numbers
    let typed: Double = HourlyRateInputFormatter.roundedToCents(clamped)
    if typed != value { value = typed }
  }

  private func applyCustomValue() {
    useTypedValue()
    showingCustomInput = false
    isInputFocused = false
  }
}

private struct TypeRateLabelStyle: LabelStyle {
  let showsTitle: Bool

  func makeBody(configuration: Configuration) -> some View {
    if showsTitle {
      Label(configuration)
    } else {
      configuration.icon
        .frame(minWidth: 20)
    }
  }
}

#Preview("Full") {
  OnboardingRateSlider(value: .constant(280), style: .full)
    .padding()
    .background(Color.tidexBackground)
}
