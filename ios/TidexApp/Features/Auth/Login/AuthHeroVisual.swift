import SwiftUI

// MARK: - Shared Auth Hero Visual

struct AuthHeroVisual: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let title: LocalizedStringResource
  let currency: String
  var subtitle: LocalizedStringResource?

  var body: some View {
    VStack(spacing: Spacing.mlg) {
      Image("TidexLogo")
        .resizable()
        .scaledToFit()
        .frame(width: Spacing.huge, height: Spacing.huge)
        .accessibilityHidden(true)

      PaycheckPreview(currency: currency, compact: dynamicTypeSize.isAccessibilitySize)

      VStack(spacing: Spacing.xs) {
        Text(title)
          .font(.title.weight(.semibold))
          .foregroundStyle(Color.tidexTextPrimary)
          .accessibilityAddTraits(.isHeader)

        if let subtitle {
          Text(subtitle)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextSecondary)
        }
      }
      .multilineTextAlignment(.center)
      .fixedSize(horizontal: false, vertical: true)
    }
  }
}

/// The welcome and account screens show the same sample payslip for the chosen currency.
struct PaycheckPreview: View {
  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let currency: String
  var compact = false

  private var amount: String {
    let hourlyWage = OnboardingCurrencyResolver.defaultHourlyWage(for: currency)
    let estimatedMonthlyHours = 162.0
    let estimatedNet = hourlyWage * estimatedMonthlyHours * 0.8
    return CurrencyConfig.format(estimatedNet, currency: currency)
  }

  var body: some View {
    if compact {
      amountLabel
        .font(.tidexFootnoteMedium)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityHidden(true)
    } else {
      payslip
    }
  }

  private var amountLabel: some View {
    Text(verbatim: amount)
      .monospacedDigit()
      .foregroundStyle(Color.tidexBlueText)
      .contentTransition(.opacity)
      .motionAnimation(.feedback, value: amount, reduceMotion: reduceMotion)
  }

  private var payslip: some View {
    let shape = RoundedRectangle(cornerRadius: CornerRadius.card, style: .continuous)
    return VStack(spacing: Spacing.sm) {
      Capsule()
        .fill(Color.tidexTextMuted.opacity(0.2))
        .frame(width: 80, height: Spacing.xs)

      amountLabel
        .font(.tidexAmountLarge)
        .lineLimit(1)
        .minimumScaleFactor(0.65)

      Color.tidexSeparator.frame(height: 1)

      VStack(spacing: Spacing.xs) {
        row(labelWidth: 80, valueWidth: 55)
        row(labelWidth: 65, valueWidth: 50)
        row(labelWidth: 90, valueWidth: 60)
      }
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.mlg)
    .frame(maxWidth: 280)
    .background {
      shape.fill(Color.tidexSurfacePrimary)
        .shadow(
          color: Color.tidexDarkBackgroundColor.opacity(colorScheme == .dark ? 0.2 : 0.06),
          radius: Spacing.xs, y: Spacing.micro)
    }
    .overlay { shape.strokeBorder(Color.tidexSeparator, lineWidth: 1) }
    .accessibilityHidden(true)
  }

  private func row(labelWidth: CGFloat, valueWidth: CGFloat) -> some View {
    HStack(spacing: Spacing.xs) {
      Capsule().frame(maxWidth: labelWidth)
      Spacer(minLength: 0)
      Capsule().frame(maxWidth: valueWidth)
    }
    .frame(height: Spacing.xxxs)
    .foregroundStyle(Color.tidexTextMuted.opacity(0.2))
  }
}

/// Back stays in the same place between the demo and the account screens.
struct PreAuthBackButton: View {
  var action: () -> Void = {
    NotificationCenter.default.post(name: .restartPreAuthOnboarding, object: nil)
  }
  @ScaledMetric(relativeTo: .body) private var symbolSize: CGFloat = Spacing.iconSizeSmall

  var body: some View {
    Button {
      Haptics.play(.light)
      action()
    } label: {
      Image(systemName: "chevron.backward")
        .font(.system(size: min(symbolSize, Spacing.iconSize), weight: .semibold))
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityHidden(true)
        .frame(width: 44, height: 44)
        .background(Color.tidexSurfaceSecondary, in: Circle())
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.commonBack))
    .accessibilityIdentifier("auth.back")
  }
}
