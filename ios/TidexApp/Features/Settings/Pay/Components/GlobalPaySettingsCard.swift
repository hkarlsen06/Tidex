import SwiftUI

// MARK: - Global Pay Settings Card

/// Payday, half-tax month and currency for a job being set up.
struct GlobalPaySettingsCard: View {
  let jobId: String?
  let currency: String
  let payrollDay: Int
  let halfTaxMonth: Int?
  let onUpdatePayrollDay: (Int) -> Void
  let onUpdateHalfTaxMonth: (Int?) -> Void
  let onUpdateCurrency: (String) -> Void

  @State private var selectedCurrency: String = "kr"
  @State private var selectedPayrollDay: Int = 1
  @State private var selectedHalfTaxMonth: Int?
  @State private var showingCurrencyPicker = false

  var body: some View {
    VStack(spacing: Spacing.lg) {
      PaySettingsSection(
        title: .settingsPayGlobalPayrollDay, footer: Text(.settingsPayGlobalPayrollDayHelper)
      ) {
        DayOfMonthGrid(selection: $selectedPayrollDay, label: PaydayText.everyMonth)
      }
      PaySettingsSection(title: nil) {
        HalfTaxMonthPicker(selection: $selectedHalfTaxMonth)
        PaySettingsRowDivider()
        currencyInput
      }
    }
    .onAppear(perform: load)
    .onChange(of: jobId) { _, _ in load() }
    .onChange(of: selectedPayrollDay) { _, newValue in onUpdatePayrollDay(newValue) }
    .onChange(of: selectedHalfTaxMonth) { _, newValue in onUpdateHalfTaxMonth(newValue) }
    .sheet(isPresented: $showingCurrencyPicker) {
      CurrencyPickerSheet(
        selectedCurrency: $selectedCurrency,
        isPresented: $showingCurrencyPicker,
        onSelect: onUpdateCurrency
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }

  private func load() {
    selectedCurrency = currency
    selectedPayrollDay = payrollDay
    selectedHalfTaxMonth = halfTaxMonth
  }

  private var currencyInput: some View {
    Button {
      showingCurrencyPicker = true
    } label: {
      PaySettingsRow(title: .settingsPayGlobalCurrency) {
        HStack(spacing: Spacing.xs) {
          Text(CurrencyConfig.get(selectedCurrency).label)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextSecondary)
            .fixedSize(horizontal: false, vertical: true)

          Image(systemName: "chevron.forward")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
      }
    }
    .buttonStyle(TidexPressStyle())
    .sensoryFeedback(.impact(weight: .light), trigger: showingCurrencyPicker) { _, new in new }
  }
}

// MARK: - Currency Picker Sheet

struct CurrencyPickerSheet: View {
  @Binding var selectedCurrency: String
  @Binding var isPresented: Bool
  var title: LocalizedStringResource = .settingsPayGlobalCurrencyTitle
  var onSelect: (String) -> Void = { _ in }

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
            onSelect(option.value)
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
      jobId: "test-job",
      currency: "kr",
      payrollDay: 15,
      halfTaxMonth: nil,
      onUpdatePayrollDay: { _ in },
      onUpdateHalfTaxMonth: { _ in },
      onUpdateCurrency: { _ in }
    )
    .padding()
  }
  .background(Color.tidexBackground)
}
