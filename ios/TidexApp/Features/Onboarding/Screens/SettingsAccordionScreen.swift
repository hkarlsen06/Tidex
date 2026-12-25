import SwiftUI

/// Screen for configuring break and tax with progressive accordion
/// Each section expands one at a time for focused input
struct SettingsAccordionScreen: View {  // swiftlint:disable:this explicit_acl explicit_top_level_acl file_types_order line_length type_body_length
  @Bindable var data: OnboardingData
  let onContinue: () -> Void
  var onBack: (() -> Void)?  // swiftlint:disable:this explicit_acl type_contents_order
  var topTrailingTitle: String?
  var onTopTrailingAction: (() -> Void)?
  var continueTitle: String = String(localized: .commonContinue)
  @ScaledMetric(relativeTo: .subheadline) private var taxPresetMinimumWidth: CGFloat = 64
  @ScaledMetric(relativeTo: .headline) private var taxInputWidth: CGFloat = 60

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var currentSection: SettingsSection? = .breakDeduction
  @State private var completedSections: Set<SettingsSection> = []
  @State private var showingTaxInput = false
  @State private var taxInputText = ""
  @FocusState private var isTaxInputFocused: Bool

  private enum SettingsSection: Int, CaseIterable {
    case breakDeduction = 0
    case tax = 1
  }

  private let taxPresets: [Double] = [22, 25, 30, 40]

  var body: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      VStack(spacing: 0) {
        if onBack != nil || topTrailingTitle != nil {
          SetupTopBar(onBack: onBack, title: topTrailingTitle, onTitleAction: onTopTrailingAction)
        }
        ScrollView {
          scrollContent
        }

        // Final continue button (visible when all sections complete)
        if allSectionsComplete {
          OnboardingButton(
            title: continueTitle,
            action: onContinue
          )
          .setupActionBar()
          .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .bottom)))
        }
      }
      .motionAnimation(.pageTransition, value: currentSection, reduceMotion: reduceMotion)
      .motionAnimation(.pageTransition, value: completedSections, reduceMotion: reduceMotion)
    }
  }

  private var scrollContent: some View {
    VStack(spacing: 0) {
      Spacer()
        .frame(height: onBack != nil ? Spacing.md : Spacing.huge)

      header

      Spacer()
        .frame(height: Spacing.xl)

      VStack(spacing: Spacing.sm) {
        breakSection

        taxSection
      }
      .tidexContainerMargins()
      .adaptiveContentWidth()

      Spacer()
        .frame(height: Spacing.xxxl)
    }
  }

  private var header: some View {
    VStack(spacing: Spacing.sm) {
      Text(.onboardingSettingsTitle)
        .font(.tidexLargeTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)

      Text(.onboardingSettingsSubtitle)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, Spacing.xl)
    .adaptiveContentWidth()
  }

  private var allSectionsComplete: Bool {
    completedSections.contains(.breakDeduction) && completedSections.contains(.tax)
  }

  // MARK: - Break Section

  @ViewBuilder
  private var breakSection: some View {
    AccordionSectionView(
      title: String(localized: .onboardingSettingsBreakTitle),
      summary: breakSummary,
      isExpanded: currentSection == .breakDeduction,
      isComplete: completedSections.contains(.breakDeduction),
      onContinue: {
        completeSection(.breakDeduction)
      },
      onHeaderTap: {
        openSection(.breakDeduction)
      }
    ) {
      VStack(alignment: .leading, spacing: Spacing.md) {
        Toggle(isOn: $data.breakEnabled) {
          Text(.onboardingSettingsBreakEnable)
            .font(.tidexSubheadline)
            .foregroundStyle(Color.tidexTextPrimary)
        }
        .tint(.tidexBrandPrimary)

        Text(.onboardingSettingsBreakHint)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)

        if data.breakEnabled {
          Text(.onboardingSettingsBreakDefault)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    }
  }

  private var breakSummary: String {
    if data.breakEnabled {
      return String(localized: .onboardingSettingsBreakEnabledSummary)
    }
    return String(localized: .onboardingSettingsBreakDisabledSummary)
  }

  // MARK: - Tax Section

  @ViewBuilder
  private var taxSection: some View {
    AccordionSectionView(
      title: String(localized: .onboardingSettingsTaxTitle),
      summary: taxSummary,
      isExpanded: currentSection == .tax,
      isComplete: completedSections.contains(.tax),
      onContinue: {
        completeSection(.tax)
      },
      onHeaderTap: {
        openSection(.tax)
      },
      isLocked: !completedSections.contains(.breakDeduction)
    ) {
      taxContent
    }
    .opacity(completedSections.contains(.breakDeduction) || currentSection == .tax ? 1 : 0.5)
  }

  private var taxContent: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      Toggle(isOn: $data.taxEnabled) {
        Text(.onboardingSettingsTaxEnable)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .tint(.tidexBrandPrimary)

      Text(.onboardingSettingsTaxHint)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)

      if data.taxEnabled {
        taxPercentageControls
      }
    }
  }

  private var taxPercentageControls: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSettingsTaxPercentage)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      taxPresetGrid

      // Current value display - tappable
      HStack {
        if showingTaxInput {
          taxInputField
        } else {
          taxValueButton
        }
        Spacer()
      }

      Slider(
        value: $data.taxPercentage,
        in: 0...50,
        step: 1,
        onEditingChanged: { isEditing in
          if isEditing {
            Haptics.play(.light)
          }
        }
      )
      .tint(.tidexBlue)
      .accessibilityLabel(Text(.onboardingSettingsTaxPercentage))
      .accessibilityValue(Text(verbatim: "\(formatTaxValue(data.taxPercentage))%"))
    }
  }

  /// Tax preset buttons
  private var taxPresetGrid: some View {
    LazyVGrid(
      columns: [GridItem(.adaptive(minimum: taxPresetMinimumWidth), spacing: Spacing.xs)],
      spacing: Spacing.xs
    ) {
      ForEach(taxPresets, id: \.self) { preset in
        PayPresetButton(title: "\(Int(preset))%", isSelected: data.taxPercentage == preset) {
          Haptics.play(.light)
          MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
            data.taxPercentage = preset
          }
        }
      }
    }
  }

  /// Editable input field
  private var taxInputField: some View {
    HStack(spacing: Spacing.xxs) {
      taxTextField

      Text("%")
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextMuted)
    }
  }

  private var taxTextField: some View {
    TextField("", text: $taxInputText)
      .font(.tidexTitle2)
      .foregroundStyle(Color.tidexBlueText)
      .keyboardType(.decimalPad)
      .multilineTextAlignment(.leading)
      .focused($isTaxInputFocused)
      .onAppear { isTaxInputFocused = true }
      .accessibilityLabel(Text(.onboardingSettingsTaxPercentage))
      .frame(maxWidth: taxInputWidth)
      .payNumberField(isFocused: isTaxInputFocused)
      // A Save tapped while the field has focus must find the typed number.
      .onChange(of: taxInputText) { useTypedValue() }
      .onChange(of: isTaxInputFocused) { _, focused in
        if !focused {
          applyTaxInput()
        }
      }
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button(String(localized: .commonDone)) {
            applyTaxInput()
          }
          .fontWeight(.semibold)
        }
      }
  }

  /// Tappable display
  private var taxValueButton: some View {
    Button(action: {
      Haptics.play(.light)
      taxInputText = formatTaxValue(data.taxPercentage)
      showingTaxInput = true
    }) {
      taxValueLabel
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(
      Text(
        verbatim:
          "\(String(localized: .onboardingSettingsTaxPercentage)), \(formatTaxValue(data.taxPercentage))%"
      )
    )
    .accessibilityInputLabels([formatTaxValue(data.taxPercentage)])
  }

  private var taxValueLabel: some View {
    HStack(spacing: Spacing.micro) {
      Text(formatTaxValue(data.taxPercentage))
        .font(.tidexTitle2)
        .foregroundStyle(Color.tidexBlueText)
        .contentTransition(reduceMotion ? .identity : .numericText())
      Text("%")
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextMuted)
    }
    .payNumberLabel()
  }

  private var taxSummary: String {
    if data.taxEnabled {
      return "\(formatTaxValue(data.taxPercentage))%"
    }
    return String(localized: .onboardingSettingsTaxDisabledSummary)
  }

  // MARK: - Helpers

  /// Opens a collapsed section. A section opens once the one before it is complete, or when it is done already.
  private func openSection(_ section: SettingsSection) {
    guard currentSection != section else { return }
    let isUnlocked: Bool
    switch section {
    case .breakDeduction:
      isUnlocked = true

    case .tax:
      isUnlocked = completedSections.contains(.tax) || completedSections.contains(.breakDeduction)
    }
    guard isUnlocked else { return }
    MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
      currentSection = section
    }
  }

  private func completeSection(_ section: SettingsSection) {
    MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
      completedSections.insert(section)

      // Move to next section
      switch section {
      case .breakDeduction:
        currentSection = .tax

      case .tax:
        // All done - collapse the final section so its completed state is visible.
        currentSection = nil
      }
    }
  }

  private func formatTaxValue(_ value: Double) -> String {
    value.formatted(.number.precision(.fractionLength(0...1)).locale(.appLocale))
  }

  private func useTypedValue() {
    // Parse the input, handling both comma and period as decimal separator
    let normalized = taxInputText.replacingOccurrences(of: ",", with: ".")
    if let parsed = Double(normalized) {
      // Clamp to valid range (0-50%)
      let clamped = min(max(parsed, 0), 50)
      let rounded = (clamped * 10).rounded() / 10
      data.taxPercentage = rounded
    }
  }

  private func applyTaxInput() {
    useTypedValue()
    showingTaxInput = false
    isTaxInputFocused = false
  }

}

// MARK: - Payday Button

private struct PaydayButton: View {
  let day: Int
  let isLast: Bool
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: {
      Haptics.play(.light)
      action()
    }) {
      Text(isLast ? String(localized: .onboardingPersonalizePaydayLastDay) : "\(day)")
        .font(.tidexButton)
        .monospacedDigit()
        .foregroundStyle(isSelected ? Color.tidexTextOnBrand : Color.tidexTextSecondary)
        .frame(minWidth: 56, minHeight: 44)
        .background(isSelected ? Color.tidexBrandPrimary : Color.tidexBackground)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
        .overlay(
          RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
            .stroke(isSelected ? Color.clear : Color.tidexBorder, lineWidth: 1)
        )
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
}

#Preview {
  SettingsAccordionScreen(data: OnboardingData(), onContinue: {})
}
