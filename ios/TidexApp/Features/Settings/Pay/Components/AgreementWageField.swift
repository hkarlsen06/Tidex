import SwiftUI

/// The hourly wage on agreement pay, under the level list. It starts at the level's table rate.
/// Someone who earns more, for example with a trade certificate supplement, types either the
/// supplement or their whole wage here and keeps the agreement's supplements and overtime. Both fields
/// set the same addition, which pay shows as «Fast tillegg».
struct AgreementWageField: View {
  let tableRate: Double
  let wage: Double
  let currency: String
  /// Called with each wage the user types, or the table rate plus each supplement they type.
  let onWageChange: (Double) -> Void
  let onReset: () -> Void

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }
  private var difference: Double { AgreementWage.addition(wage: wage, tableRate: tableRate) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      AgreementAmountRow(
        label: .settingsPayAgreementWageAdditionLabel, value: max(0, difference),
        currency: currency, allowsZero: true,
        accessibilityID: "pay-settings.agreement-wage-addition"
      ) { onWageChange(AgreementWage.wage(tableRate: tableRate, addition: $0)) }

      AgreementAmountRow(
        label: .settingsPayAgreementWageLabel, value: wage, currency: currency, allowsZero: false,
        accessibilityID: "pay-settings.agreement-wage", onChange: onWageChange)

      Text(.settingsPayAgreementWageHintEither)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
        .labelInset(CornerRadius.lg)

      // A wage over the table already reads as the supplement above; one under it says so here.
      if difference < 0 {
        belowRow
          .labelInset(CornerRadius.lg)
      }
    }
  }

  private var belowRow: some View {
    let text = String(localized: .settingsPayAgreementWageBelow(summary.amount(-difference)))
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) {
        belowText(text)
        Spacer(minLength: Spacing.xs)
        resetButton
      }
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        belowText(text)
        resetButton
      }
    }
  }

  private func belowText(_ text: String) -> some View {
    Text(verbatim: "\(text) (\(summary.amount(tableRate)))")
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)
      .fixedSize(horizontal: false, vertical: true)
  }

  private var resetButton: some View {
    Button {
      Haptics.play(.light)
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
}

/// One labelled amount per hour. It shows `value` unless the user is typing in it.
private struct AgreementAmountRow: View {
  let label: LocalizedStringResource
  let value: Double
  let currency: String
  /// The supplement can be 0, which means the table rate. A wage can't.
  let allowsZero: Bool
  let accessibilityID: String
  let onChange: (Double) -> Void

  @State private var text = ""
  @FocusState private var isFocused: Bool

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) {
        labelText
        Spacer(minLength: Spacing.xs)
        field
      }
      VStack(alignment: .leading, spacing: Spacing.xs) {
        labelText
        field
      }
    }
    .onAppear { text = HourlyRateInputFormatter.display(value) }
    .onChange(of: value) { _, newValue in
      if !isFocused { text = HourlyRateInputFormatter.display(newValue) }
    }
    .onChange(of: isFocused) { _, focused in
      if !focused { text = HourlyRateInputFormatter.display(value) }
    }
  }

  private var labelText: some View {
    Text(label)
      .font(.tidexBodyMedium)
      .foregroundStyle(Color.tidexTextPrimary)
      .labelInset(CornerRadius.lg)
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
        .accessibilityLabel(Text(label))
        .accessibilityIdentifier(accessibilityID)
        .onChange(of: text) { _, newText in
          guard isFocused, let typed = HourlyRateInputFormatter.parse(newText),
            allowsZero ? typed >= 0 : typed > 0
          else { return }
          onChange(HourlyRateInputFormatter.roundedToCents(min(typed, 10_000)))
        }
      Text(verbatim: perHourSuffix)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextMuted)
        .accessibilityHidden(true)
    }
  }

  /// "kr/t" for a suffix currency, the per-hour suffix alone otherwise.
  private var perHourSuffix: String {
    let perHour = String(localized: .commonPerHourShort)
    return CurrencyConfig.get(currency).display == .prefix ? perHour : "\(currency)\(perHour)"
  }
}
