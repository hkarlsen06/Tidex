// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_types_order identifier_name no_magic_numbers number_separator
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable type_contents_order
import SwiftUI

/// Currency-formatted rolling text using the user's selected currency
/// Uses SwiftUI's built-in content transition for smooth digit animations
struct CurrencyCountUpText: View {
  let amount: Double
  let duration: Double
  let animateChanges: Bool

  @Environment(\.userCurrency) private var currency
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Track the displayed amount for animation
  @State private var displayedAmount: Double

  init(
    amount: Double,
    duration: Double = 1.0,
    animateOnAppear: Bool = true,
    animateChanges: Bool = true,
    animateFrom: Double? = nil
  ) {
    self.amount = amount
    self.duration = duration
    self.animateChanges = animateChanges
    self._displayedAmount = State(initialValue: animateFrom ?? (animateOnAppear ? 0 : amount))
  }

  var body: some View {
    let visibleAmount = reduceMotion ? amount : displayedAmount
    Text(CurrencyConfig.format(visibleAmount, currency: currency))
      .monospacedDigit()
      .contentTransition(reduceMotion ? .identity : .numericText(value: visibleAmount))
      .accessibilityLabel(CurrencyConfig.format(amount, currency: currency))
      .onAppear {
        guard displayedAmount != amount else { return }
        withAnimation(reduceMotion ? nil : .spring(duration: duration, bounce: 0)) {
          displayedAmount = amount
        }
      }
      .onChange(of: amount) { _, newValue in
        let changed =
          CurrencyConfig.format(displayedAmount, currency: currency)
          != CurrencyConfig.format(newValue, currency: currency)
        let shouldAnimate = changed && animateChanges && !reduceMotion
        withAnimation(shouldAnimate ? .spring(duration: duration, bounce: 0) : nil) {
          displayedAmount = newValue
        }
      }
  }
}

// MARK: - Previews

#Preview("Currency") {
  VStack(spacing: Spacing.lg) {
    CurrencyCountUpText(amount: 24_650)
      .font(.system(size: 48, weight: .bold))
      .foregroundStyle(Color.tidexBlueText)

    CurrencyCountUpText(amount: 31_200)
      .font(.system(size: 48, weight: .bold))
      .foregroundStyle(Color.tidexSuccess)
  }
  .padding()
  .background(Color.tidexBackground)
}

#Preview("Large Number") {
  CurrencyCountUpText(amount: 156_789)
    .font(.system(size: 72, weight: .bold))
    .foregroundStyle(Color.tidexBlueText)
    .padding()
    .background(Color.tidexBackground)
}

#Preview("Value Changes") {
  struct ValueChangePreview: View {
    @State private var amount: Double = 1_234

    var body: some View {
      VStack(spacing: Spacing.lg) {
        CurrencyCountUpText(amount: amount)
          .font(.system(size: 48, weight: .bold))
          .foregroundStyle(Color.tidexBlueText)

        HStack(spacing: Spacing.md) {
          Button("-500") { amount = max(0, amount - 500) }
          Button("+500") { amount += 500 }
          Button("Random") { amount = Double.random(in: 1_000...50_000) }
        }
        .buttonStyle(.bordered)
      }
      .padding()
      .background(Color.tidexBackground)
    }
  }

  return ValueChangePreview()
}
