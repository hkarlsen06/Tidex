import SwiftUI

/// Currency selector for onboarding
/// Shows current currency with a dropdown to select from available options
struct CurrencySelector: View {
  @Binding var selectedCurrency: String
  /// A saved job keeps the currency it was created with.
  var isLocked = false

  @State private var showingPicker = false

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      // Label
      Text(.onboardingCurrencyLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityHidden(true)

      // Selector button
      Button(action: {
        Haptics.play(.light)
        showingPicker = true
      }) {
        HStack {
          Text(CurrencyConfig.get(selectedCurrency).label)
            .font(.tidexBodyMedium)
            .foregroundStyle(Color.tidexTextPrimary)

          Spacer()

          Image(systemName: isLocked ? "lock.fill" : "chevron.down")
            .font(.tidexLabelStrong)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.sm)
        .frame(minHeight: Spacing.buttonHeight)
        .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.field))
        .tidexFieldOutline(isFocused: showingPicker)
      }
      .buttonStyle(TidexPressStyle())
      .disabled(isLocked)
      .accessibilityLabel(Text(.onboardingCurrencyLabel))
      .accessibilityValue(Text(CurrencyConfig.get(selectedCurrency).label))
      .accessibilityInputLabels([CurrencyConfig.get(selectedCurrency).label])
    }
    .sheet(isPresented: $showingPicker) {
      CurrencyPickerSheet(
        selectedCurrency: $selectedCurrency,
        isPresented: $showingPicker,
        title: .onboardingCurrencyTitle
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }
}

/// Capsule-style currency selector used in pre-auth simulator header.
struct OnboardingCurrencyCapsuleSelector: View {
  @Binding var selectedCurrency: String

  @State private var showingPicker = false

  var body: some View {
    Button(action: {
      Haptics.play(.light)
      showingPicker = true
    }) {
      HStack(spacing: Spacing.xxxs) {
        Text(CurrencyConfig.get(selectedCurrency).value)
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexTextSecondary)
          .lineLimit(1)

        Image(systemName: "chevron.down")
          .font(.caption.weight(.semibold))
          .foregroundStyle(Color.tidexTextMuted)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .frame(minWidth: 44, minHeight: 44)
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .tidexGlass(shape: .capsule, interactive: true)
    .accessibilityLabel(Text(.onboardingCurrencyTitle))
    .accessibilityValue(Text(CurrencyConfig.get(selectedCurrency).label))
    .accessibilityInputLabels([CurrencyConfig.get(selectedCurrency).value])
    .sheet(isPresented: $showingPicker) {
      CurrencyPickerSheet(
        selectedCurrency: $selectedCurrency,
        isPresented: $showingPicker,
        title: .onboardingCurrencyTitle
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }
}

#Preview {
  VStack {
    CurrencySelector(selectedCurrency: .constant("kr"))
      .padding()

    OnboardingCurrencyCapsuleSelector(selectedCurrency: .constant("$"))
      .padding()
  }
  .background(Color.tidexBackground)
}
