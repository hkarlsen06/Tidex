import SwiftUI

/// Currency selector for onboarding
/// Shows current currency with a dropdown to select from available options
struct CurrencySelector: View {
  @Binding var selectedCurrency: String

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

          Image(systemName: "chevron.down")
            .font(.tidexLabelStrong)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.sm)
        .background(Color.tidexSurfaceSecondary)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
        .overlay(
          RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous)
            .stroke(Color.tidexBorder, lineWidth: 1)
        )
      }
      .buttonStyle(.plain)
      .accessibilityLabel(Text(.onboardingCurrencyLabel))
      .accessibilityValue(Text(CurrencyConfig.get(selectedCurrency).label))
      .accessibilityInputLabels([CurrencyConfig.get(selectedCurrency).label])
    }
    .sheet(isPresented: $showingPicker) {
      OnboardingCurrencyPickerSheet(
        selectedCurrency: $selectedCurrency,
        isPresented: $showingPicker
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
    }
    .buttonStyle(.plain)
    .tidexGlass(shape: .capsule, interactive: true)
    .accessibilityLabel(Text(.onboardingCurrencyTitle))
    .accessibilityValue(Text(CurrencyConfig.get(selectedCurrency).label))
    .accessibilityInputLabels([CurrencyConfig.get(selectedCurrency).value])
    .sheet(isPresented: $showingPicker) {
      OnboardingCurrencyPickerSheet(
        selectedCurrency: $selectedCurrency,
        isPresented: $showingPicker
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }
}

// MARK: - Currency Picker Sheet

struct OnboardingCurrencyPickerSheet: View {
  @Binding var selectedCurrency: String
  @Binding var isPresented: Bool

  var body: some View {
    NavigationStack {
      ZStack {
        Color.tidexBackground
          .ignoresSafeArea()

        currencyList
      }
      .navigationTitle(String(localized: .onboardingCurrencyTitle))
      .navigationBarTitleDisplayMode(.inline)
      .sensoryFeedback(.impact(weight: .light), trigger: selectedCurrency)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .commonCancel)) {
            isPresented = false
          }
        }
      }
    }
  }

  private var currencyList: some View {
    ScrollView {
      LazyVStack(spacing: 0, pinnedViews: .sectionHeaders) {
        ForEach(CurrencyConfig.groups) { group in
          Section {
            ForEach(group.options) { option in
              CurrencyRow(
                option: option,
                isSelected: selectedCurrency == option.value,
                action: {
                  selectedCurrency = option.value
                  isPresented = false
                }
              )
            }
          } header: {
            HStack {
              Text(group.localizedLabel)
                .font(.tidexFootnoteStrong)
                .foregroundStyle(Color.tidexTextMuted)
                .textCase(.uppercase)
                .accessibilityAddTraits(.isHeader)
              Spacer()
            }
            .contentMargins(for: .container, edges: .horizontal)
            .padding(.vertical, Spacing.xs)
            .background(Color.tidexBackground)
          }
        }
      }
      .padding(.top, Spacing.xs)
    }
  }
}

// MARK: - Currency Row

private struct CurrencyRow: View {
  let option: CurrencyOption
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack {
        Text(option.label)
          .font(isSelected ? .tidexHeadline : .tidexBody)
          .foregroundStyle(Color.tidexTextPrimary)

        Spacer()

        if isSelected {
          Image(systemName: "checkmark")
            .font(.tidexButton)
            .foregroundStyle(Color.tidexBlueText)
            .accessibilityHidden(true)
        }
      }
      .contentShape(Rectangle())
      .contentMargins(for: .container, edges: .horizontal)
      .padding(.vertical, Spacing.sm)
      .background(isSelected ? Color.tidexBrandPrimary.opacity(0.08) : Color.clear)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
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
