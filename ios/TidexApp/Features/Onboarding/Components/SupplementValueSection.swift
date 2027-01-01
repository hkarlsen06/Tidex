import SwiftUI

/// Value step of the supplement rule editor: quick values, tap-to-edit amount and slider.
struct SupplementValueSection: View {
  /// A fixed amount per hour, or else a percentage.
  let isFixed: Bool
  @Binding var value: Double
  let currency: String
  /// Hour suffix for the fixed rate display (e.g. "kr/t", "$/hr")
  let hourRateSuffix: String

  @State private var showingValueInput = false
  @State private var valueInputText = ""
  @FocusState private var isValueInputFocused: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .subheadline) private var presetWidth: CGFloat = 88
  @ScaledMetric(relativeTo: .title2) private var inputWidth: CGFloat = 80

  private var currencyConfig: CurrencyOption {
    CurrencyConfig.get(currency)
  }

  private var unitSuffix: String {
    isFixed ? hourRateSuffix : "%"
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSupplementsValueLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      // Quick value buttons. They wrap into a grid when large text makes the row too wide.
      quickValueButtons

      valueEditor
    }
  }

  private var quickValueButtons: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xs) { quickValueItems }
      LazyVGrid(
        columns: [GridItem(.adaptive(minimum: presetWidth), spacing: Spacing.xs)],
        alignment: .leading,
        spacing: Spacing.xs
      ) { quickValueItems }
    }
  }

  private var quickValueItems: some View {
    ForEach(quickValues, id: \.self) { quickValue in
      PayPresetButton(
        title: title(quickValue),
        isSelected: value == quickValue
      ) {
        Haptics.play(.light)
        MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
          value = quickValue
        }
      }
      .accessibilityLabel(Text(verbatim: spokenValue(quickValue)))
      .accessibilityInputLabels([Text(verbatim: title(quickValue))])
    }
  }

  /// What VoiceOver reads for the amount, for example "45 kr/t".
  private func spokenValue(_ amount: Double) -> String {
    "\(HourlyRateInputFormatter.display(amount)) \(unitSuffix)"
  }

  private func title(_ quickValue: Double) -> String {
    isFixed ? "+\(Int(quickValue))" : "\(Int(quickValue))%"
  }

  private var valueEditor: some View {
    VStack(spacing: Spacing.xs) {
      let layout =
        dynamicTypeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
        : AnyLayout(HStackLayout(spacing: Spacing.xs))
      layout {
        if showingValueInput {
          valueTextField
        } else {
          valueDisplayButton
        }
        Text(unitSuffix)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextMuted)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Slider(
        value: $value,
        in: valueRange,
        step: 1,
        onEditingChanged: { isEditing in
          if isEditing {
            Haptics.play(.light)
          }
        }
      )
      .tint(.tidexBlue)
      .accessibilityLabel(Text(.onboardingSupplementsValueLabel))
      .accessibilityValue(Text(spokenValue(value)))
    }
    .padding(Spacing.md)
    .background(Color.tidexSurfaceSecondary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
  }

  private var valueTextField: some View {
    TextField("", text: $valueInputText)
      .font(.tidexLargeTitle)
      .foregroundStyle(Color.tidexBlueText)
      .keyboardType(.decimalPad)
      .multilineTextAlignment(.leading)
      .focused($isValueInputFocused)
      .onAppear { isValueInputFocused = true }
      .accessibilityLabel(Text(.onboardingSupplementsValueLabel))
      .frame(maxWidth: inputWidth)
      .payNumberField(isFocused: isValueInputFocused)
      // A Save tapped while the field has focus must find the typed number.
      .onChange(of: valueInputText) { useTypedValue() }
      .onChange(of: isValueInputFocused) { _, focused in
        if !focused {
          applyValueInput()
        }
      }
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button(String(localized: .commonDone)) {
            applyValueInput()
          }
          .fontWeight(.semibold)
        }
      }
  }

  private var valueDisplayButton: some View {
    Button(action: {
      Haptics.play(.light)
      valueInputText = HourlyRateInputFormatter.display(value)
      showingValueInput = true
    }) {
      Text(HourlyRateInputFormatter.display(value))
        .font(.tidexLargeTitle)
        .foregroundStyle(Color.tidexBlueText)
        .contentTransition(reduceMotion ? .identity : .numericText())
        .payNumberLabel()
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(
      Text(
        verbatim: "\(String(localized: .onboardingSupplementsValueLabel)), \(spokenValue(value))")
    )
    .accessibilityInputLabels([HourlyRateInputFormatter.display(value)])
  }

  private func useTypedValue() {
    if let parsed = HourlyRateInputFormatter.parse(valueInputText) {
      value = HourlyRateInputFormatter.roundedToCents(
        min(max(parsed, valueRange.lowerBound), valueRange.upperBound))
    }
  }

  private func applyValueInput() {
    useTypedValue()
    showingValueInput = false
    isValueInputFocused = false
  }

  private var quickValues: [Double] {
    if isFixed {
      // Quick values based on currency tier
      switch currencyConfig.wageRangeTier {
      case .high:
        // NOK, CZK, Ruble - higher nominal values
        return [22, 45, 55, 110, 115]

      case .medium:
        // USD, EUR, GBP, etc. - lower nominal values
        return [2, 5, 10, 15, 20]

      case .low:
        // INR, BRL, ZAR, etc. - mid-range nominal values
        return [10, 25, 50, 75, 100]

      case .veryLow:
        // JPY, KRW - very high nominal values
        return [100, 250, 500, 750, 1_000]  // swiftlint:disable:this no_magic_numbers

      case .ultraLow:
        // IDR, VND - five-digit nominal values
        return [1_000, 2_500, 5_000, 7_500, 10_000]  // swiftlint:disable:this no_magic_numbers
      }
    }
    return [25, 50, 100, 150]
  }

  private var valueRange: ClosedRange<Double> {
    if isFixed {
      // Value range based on currency tier
      switch currencyConfig.wageRangeTier {
      case .high:
        return 1...200

      case .medium:
        return 1...50

      case .low:
        return 1...500

      case .veryLow:
        return 1...2_000  // swiftlint:disable:this no_magic_numbers

      case .ultraLow:
        return 1...20_000  // swiftlint:disable:this no_magic_numbers
      }
    }
    return 1...200
  }
}
