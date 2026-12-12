import SwiftUI

// MARK: - Tax Deduction Section

/// Section for configuring tax deduction settings
struct TaxDeductionSection: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .subheadline) private var presetMinimumWidth: CGFloat = 60
  @ScaledMetric(relativeTo: .headline) private var percentageInputWidth: CGFloat = 64
  @Binding var enabled: Bool
  @Binding var percentage: Double

  @State private var showingPercentageInput = false
  @FocusState private var isPercentageInputFocused: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      // Section header with toggle
      Toggle(isOn: $enabled) {
        Text(.settingsPayEditorTaxTitle)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .accessibilityIdentifier("pay-settings.tax-toggle")
      .tint(.tidexBrandPrimary)

      Text(.settingsPayEditorTaxDescription)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)

      // Percentage input (only shown when enabled)
      if enabled {
        percentageInput
          .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))

        Text(.settingsPayEditorTaxFlatRateHint)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
          .transition(.opacity)
      }

      Text(.settingsPayReviewDateExplanation)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
    }
    .motionAnimation(.feedback, value: enabled, reduceMotion: reduceMotion)
  }

  // MARK: - Percentage Input

  @ViewBuilder
  private var percentageInput: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayEditorTaxPercentage)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      VStack(spacing: Spacing.sm) {
        quickPercentageGrid
        percentageSliderRow
      }
    }
    .sensoryFeedback(.selection, trigger: percentage)
    .sensoryFeedback(.impact(weight: .light), trigger: showingPercentageInput)
  }

  private var quickPercentageGrid: some View {
    LazyVGrid(
      columns: [GridItem(.adaptive(minimum: presetMinimumWidth), spacing: Spacing.xs)],
      spacing: Spacing.xs
    ) {
      ForEach([0, 20, 22, 25, 30], id: \.self) { value in
        PayPresetButton(
          title: "\(value)%",
          isSelected: percentage == Double(value),
          showsCheckmark: true
        ) {
          MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
            percentage = Double(value)
          }
        }
      }
    }
  }

  /// Slider with value display
  private var percentageSliderRow: some View {
    sliderRowLayout {
      Group {
        if showingPercentageInput {
          percentageTextField
        } else {
          percentageValueButton
        }
      }
      .frame(width: percentageInputWidth + Spacing.xl, alignment: .leading)

      Slider(value: $percentage, in: 0...50, step: 1)
        .tint(.tidexBlue)
        // A different name from the value button, so Voice Control can tell them apart.
        .accessibilityLabel(Text(.settingsAccessibilityTaxPercentageSlider))
        .accessibilityValue(FormatterCache.percentagePoints(percentage))
    }
    .padding(Spacing.sm)
    .background(Color.tidexSurfaceSecondary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
  }

  private var sliderRowLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
  }

  /// The number as it is drawn on screen, for Voice Control.
  private var visiblePercentageLabel: String {
    let number = percentage.formatted(.number.precision(.fractionLength(0...1)).locale(.appLocale))
    return "\(number)%"
  }

  private var percentageTextField: some View {
    HStack(spacing: Spacing.micro) {
      percentageInputField

      Text("%")
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextMuted)
    }
  }

  private var percentageInputField: some View {
    TextField(
      "",
      value: $percentage,
      format: .number.precision(.fractionLength(0...1)).locale(.appLocale)
    )
    .font(.tidexTitle2)
    .foregroundStyle(Color.tidexBlueText)
    .keyboardType(.decimalPad)
    .multilineTextAlignment(.trailing)
    .focused($isPercentageInputFocused)
    .frame(maxWidth: percentageInputWidth)
    .accessibilityLabel(Text(.settingsPayEditorTaxPercentage))
    .payNumberField(isFocused: isPercentageInputFocused)
    .onChange(of: percentage) { _, newValue in
      let clamped = min(max(newValue, 0), 100)
      if clamped != newValue { percentage = clamped }
    }
    .onChange(of: isPercentageInputFocused) { _, focused in
      if !focused {
        showingPercentageInput = false
      }
    }
    .toolbar { keyboardDoneToolbar }
  }

  @ToolbarContentBuilder
  private var keyboardDoneToolbar: some ToolbarContent {
    ToolbarItemGroup(placement: .keyboard) {
      Spacer()
      Button(String(localized: .commonDone)) {
        isPercentageInputFocused = false
      }
      .fontWeight(.semibold)
    }
  }

  private var percentageValueButton: some View {
    Button(action: {
      showingPercentageInput = true
      isPercentageInputFocused = true
    }) {
      HStack(spacing: Spacing.micro) {
        Text(
          percentage, format: .number.precision(.fractionLength(0...1)).locale(.appLocale)
        )
        .font(.tidexTitle2)
        .monospacedDigit()
        .foregroundStyle(Color.tidexBlueText)
        .contentTransition(reduceMotion ? .identity : .numericText())

        Text("%")
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextMuted)
      }
      .payNumberLabel()
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.settingsPayEditorTaxPercentage))
    .accessibilityValue(FormatterCache.percentagePoints(percentage))
    // The visible text is the number, so Voice Control users can say what they see.
    .accessibilityInputLabels([Text(visiblePercentageLabel), Text(.settingsPayEditorTaxPercentage)])
  }
}

// MARK: - Preview

#Preview {
  ScrollView {
    TaxDeductionSection(
      enabled: .constant(true),
      percentage: .constant(22)
    )
    .padding()
  }
  .background(Color.tidexBackground)
}
