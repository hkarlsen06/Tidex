import SwiftUI

// MARK: - Global Pay Settings Card

/// Payday, half-tax month and currency for a job being set up.
struct GlobalPaySettingsCard: View {
  let currency: String
  @Binding var payrollDay: Int
  @Binding var halfTaxMonth: Int?

  var body: some View {
    VStack(spacing: Spacing.lg) {
      PaySettingsSection(
        title: .settingsPayGlobalPayrollDay, footer: Text(.settingsPayGlobalPayrollDayHelper)
      ) {
        DayOfMonthGrid(selection: $payrollDay, label: PaydayText.everyMonth)
      }
      PaySettingsSection(title: nil) {
        HalfTaxMonthPicker(selection: $halfTaxMonth)
        PaySettingsRowDivider()
        currencyRow
      }
    }
  }

  /// Shown without a picker, because the server keeps the currency a job was created with.
  private var currencyRow: some View {
    PaySettingsRow(title: .settingsPayGlobalCurrency) {
      Text(CurrencyConfig.get(currency).label)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}

// MARK: - Currency Picker Sheet

struct CurrencyPickerSheet: View {
  @Binding var selectedCurrency: String
  @Binding var isPresented: Bool
  var title: LocalizedStringResource = .settingsPayGlobalCurrencyTitle

  var body: some View {
    NavigationStack {
      currencyList
        .navigationTitle(String(localized: title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button(String(localized: .commonCancel)) {
              isPresented = false
            }
          }
        }
    }
    .sensoryFeedback(.selection, trigger: selectedCurrency)
  }

  private var currencyList: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      ScrollView {
        LazyVStack(spacing: 0, pinnedViews: .sectionHeaders) {
          ForEach(CurrencyConfig.groups) { group in
            currencySection(for: group)
          }
        }
        .padding(.top, Spacing.xs)
      }
    }
  }

  private func currencySection(for group: CurrencyGroup) -> some View {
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
      .tidexContainerMargins()
      .padding(.vertical, Spacing.xs)
      .background(Color.tidexBackground)
    }
  }
}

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
      .tidexContainerMargins()
      .padding(.vertical, Spacing.sm)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
      .background(isSelected ? Color.tidexBrandPrimary.opacity(0.08) : Color.clear)
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
}

// MARK: - Preview

#Preview {
  ScrollView {
    GlobalPaySettingsCard(
      currency: "kr",
      payrollDay: .constant(15),
      halfTaxMonth: .constant(nil)
    )
    .padding()
  }
  .background(Color.tidexBackground)
}
