import SwiftUI

/// The hourly wage on agreement pay, under the level list. It starts at the level's table rate.
/// Someone who earns more, for example with a trade certificate supplement, types their wage here and
/// keeps the agreement's supplements and overtime.
struct AgreementWageField: View {
  let tableRate: Double
  let wage: Double
  let currency: String
  /// Called with each wage the user types.
  let onWageChange: (Double) -> Void
  let onReset: () -> Void

  @State private var text = ""
  @FocusState private var isFocused: Bool

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }
  private var difference: Double { AgreementWage.addition(wage: wage, tableRate: tableRate) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Spacing.sm) {
          label
          Spacer(minLength: Spacing.xs)
          field
        }
        VStack(alignment: .leading, spacing: Spacing.xs) {
          label
          field
        }
      }

      Text(.settingsPayAgreementWageHint)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)

      if difference != 0 {
        differenceRow
      }
    }
    .onAppear { text = HourlyRateInputFormatter.display(wage) }
    .onChange(of: wage) { _, newWage in
      if !isFocused { text = HourlyRateInputFormatter.display(newWage) }
    }
    .onChange(of: isFocused) { _, focused in
      if !focused { text = HourlyRateInputFormatter.display(wage) }
    }
  }

  private var label: some View {
    Text(.settingsPayAgreementWageLabel)
      .font(.tidexBodyMedium)
      .foregroundStyle(Color.tidexTextPrimary)
  }

  private var field: some View {
    HStack(spacing: Spacing.xxs) {
      TextField("", text: $text)
        .font(.tidexButton)
        .foregroundStyle(Color.tidexBlueText)
        .keyboardType(.decimalPad)
        .multilineTextAlignment(.trailing)
        .focused($isFocused)
        .frame(minWidth: 72, maxWidth: 120)
        .payNumberField(isFocused: isFocused)
        .accessibilityLabel(Text(.settingsPayAgreementWageLabel))
        .accessibilityIdentifier("pay-settings.agreement-wage")
        .onChange(of: text) { _, newText in
          guard isFocused, let typed = HourlyRateInputFormatter.parse(newText), typed > 0 else {
            return
          }
          onWageChange(HourlyRateInputFormatter.roundedToCents(min(typed, 10_000)))
        }
      Text(verbatim: perHourSuffix)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextMuted)
        .accessibilityHidden(true)
    }
  }

  private var differenceRow: some View {
    let amount = summary.amount(abs(difference))
    let text =
      difference > 0
      ? String(localized: .settingsPayAgreementWageAbove(amount))
      : String(localized: .settingsPayAgreementWageBelow(amount))
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) {
        differenceText(text)
        Spacer(minLength: Spacing.xs)
        resetButton
      }
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        differenceText(text)
        resetButton
      }
    }
  }

  private func differenceText(_ text: String) -> some View {
    Text(verbatim: "\(text) (\(summary.amount(tableRate)))")
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)
      .fixedSize(horizontal: false, vertical: true)
  }

  private var resetButton: some View {
    Button {
      Haptics.play(.light)
      isFocused = false
      onReset()
    } label: {
      Text(.settingsPayAgreementWageReset)
        .font(.tidexFootnote.weight(.medium))
        .foregroundStyle(Color.tidexBlueText)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }

  /// "kr/t" for a suffix currency, the per-hour suffix alone otherwise.
  private var perHourSuffix: String {
    let perHour = String(localized: .commonPerHourShort)
    return CurrencyConfig.get(currency).display == .prefix ? perHour : "\(currency)\(perHour)"
  }
}
