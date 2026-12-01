import SwiftUI

// MARK: - Global Pay Settings Card

/// Card for a job's pay settings that have no dates: currency and pay period, and the payday
/// and half-tax month where a caller shows them.
struct GlobalPaySettingsCard: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  var title: LocalizedStringResource = .settingsPayGlobalTitle
  let jobId: String?
  let currency: String
  let payrollDay: Int
  let halfTaxMonth: Int?
  let canChangeCurrency: Bool
  /// Shows the payday picker when set.
  var onUpdatePayrollDay: ((Int) -> Void)?
  /// Shows the half-tax month picker when set.
  var onUpdateHalfTaxMonth: ((Int?) async -> Void)?
  let onUpdateCurrency: (String) async -> Void
  var payPeriod: PayPeriod = .calendarMonth
  /// Shows the pay period picker when set.
  var onUpdatePayPeriod: ((PayPeriod) async -> Void)?

  @State private var selectedCurrency: String = "kr"
  @State private var selectedPayrollDay: Int = 1
  @State private var selectedHalfTaxMonth: Int?
  @State private var initializedJobId: String?
  @State private var showingCurrencyPicker = false

  var body: some View {
    PaySettingsSection(title: title, footer: footer) {
      if let onUpdatePayPeriod {
        PayPeriodSettingsSection(
          jobId: jobId,
          payPeriod: payPeriod,
          payrollDay: selectedPayrollDay,
          onUpdate: onUpdatePayPeriod
        )
        PaySettingsRowDivider()
      }

      // Two-weekly pay has its own paydays, so the monthly payday only applies to monthly periods.
      if let onUpdatePayrollDay, !payPeriod.isBiweekly {
        PayrollDayPickerRow(selection: $selectedPayrollDay)
          .onChange(of: selectedPayrollDay) { _, newValue in
            onUpdatePayrollDay(newValue)
          }
        PaySettingsRowDivider()
      }

      if onUpdateHalfTaxMonth != nil {
        halfTaxMonthPicker
        PaySettingsRowDivider()
      }
      currencyInput
    }
    .onAppear {
      initializeFromInputs(force: true)
    }
    .onChange(of: jobId) { _, _ in
      initializeFromInputs(force: true)
    }
    .sheet(isPresented: $showingCurrencyPicker) {
      CurrencyPickerSheet(
        selectedCurrency: $selectedCurrency,
        isPresented: $showingCurrencyPicker,
        onSelect: { newCurrency in
          Task {
            await onUpdateCurrency(newCurrency)
          }
        }
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }

  private func initializeFromInputs(force: Bool = false) {
    if !force, initializedJobId == jobId {
      return
    }

    selectedCurrency = currency

    selectedPayrollDay = payrollDay
    selectedHalfTaxMonth = halfTaxMonth
    initializedJobId = jobId
  }

  // MARK: - Footer

  /// The pay period example explains the payday when it is shown, so the long helper
  /// only appears where the pay period picker is hidden.
  private var footer: Text? {
    if !canChangeCurrency {
      return Text(.settingsPayCurrencyTariffWarning)
    }
    if onUpdatePayPeriod == nil, payPeriod.isCalendarMonth {
      return Text(.settingsPayGlobalPayrollDayHelper)
    }
    return nil
  }

  // MARK: - Currency Input

  private var currencyInput: some View {
    Button {
      showingCurrencyPicker = true
    } label: {
      PaySettingsRow(title: .settingsPayGlobalCurrency) {
        HStack(spacing: Spacing.xs) {
          Text(CurrencyConfig.get(selectedCurrency).label)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextSecondary)
            .lineLimit(dynamicTypeSize.isAccessibilitySize ? nil : 1)

          Image(systemName: canChangeCurrency ? "chevron.right" : "lock.fill")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
      }
    }
    .buttonStyle(.plain)
    .disabled(!canChangeCurrency)
    .sensoryFeedback(.impact(weight: .light), trigger: showingCurrencyPicker) { _, new in new }
  }

  // MARK: - Half-Tax Month Picker

  private var halfTaxMonthPicker: some View {
    PaySettingsPickerRow(title: .settingsPayGlobalHalfTaxMonth, selection: $selectedHalfTaxMonth) {
      HalfTaxMonthOptions()
    }
    .onChange(of: selectedHalfTaxMonth) { _, newValue in
      Task {
        await onUpdateHalfTaxMonth?(newValue)
      }
    }
    .sensoryFeedback(.selection, trigger: selectedHalfTaxMonth)
  }
}

/// The monthly payday, from the 1st to the last day of the month.
struct PayrollDayPickerRow: View {
  @Binding var selection: Int
  var title: LocalizedStringResource = .settingsPayGlobalPayrollDay

  var body: some View {
    PaySettingsPickerRow(title: title, selection: $selection) {
      ForEach(1...31, id: \.self) { day in
        Text(Self.title(for: day)).tag(day)
      }
    }
    .sensoryFeedback(.selection, trigger: selection)
  }

  static func title(for day: Int) -> String {
    if day == 31 {
      return String(localized: .settingsPayPayrollDayLastDay)
    }
    let ordinal: String
    if Locale.current.isNorwegian {
      ordinal = "\(day)"
    } else {
      let suffix: String
      switch day {
      case 1, 21, 31: suffix = "st"
      case 2, 22: suffix = "nd"
      case 3, 23: suffix = "rd"
      default: suffix = "th"
      }
      ordinal = "\(day)\(suffix)"
    }
    return String(localized: .settingsPayPayrollDayFormat(ordinal))
  }
}

/// The months a job can withhold half tax in.
struct HalfTaxMonthOptions: View {
  var body: some View {
    Text(.settingsPayGlobalHalfTaxMonthOff)
      .tag(nil as Int?)
    Text(.settingsPayGlobalHalfTaxMonthNovember)
      .tag(11 as Int?)
    Text(.settingsPayGlobalHalfTaxMonthDecember)
      .tag(12 as Int?)
  }
}

// MARK: - Currency Picker Sheet

private struct CurrencyPickerSheet: View {
  @Binding var selectedCurrency: String
  @Binding var isPresented: Bool
  let onSelect: (String) -> Void

  var body: some View {
    NavigationStack {
      currencyList
        .navigationTitle(String(localized: .settingsPayGlobalCurrencyTitle))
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
      .padding(.horizontal, Spacing.mlg)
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
      .contentShape(Rectangle())
      .padding(.horizontal, Spacing.mlg)
      .padding(.vertical, Spacing.sm)
      .background(isSelected ? Color.tidexBrandPrimary.opacity(0.08) : Color.clear)
    }
    .buttonStyle(.plain)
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
      canChangeCurrency: true,
      onUpdatePayrollDay: { _ in },
      onUpdateHalfTaxMonth: { _ in },
      onUpdateCurrency: { _ in }
    )
    .padding()
  }
  .background(Color.tidexBackground)
}
