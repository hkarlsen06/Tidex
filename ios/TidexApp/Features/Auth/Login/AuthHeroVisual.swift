import SwiftUI

// MARK: - Shared Auth Hero Visual

struct AuthHeroVisual: View {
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

      PaycheckPreview(currency: currency)

      VStack(spacing: Spacing.xs) {
        Text(title)
          .font(.tidexScreenTitle)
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

  private var amount: String {
    let hourlyWage = OnboardingCurrencyResolver.defaultHourlyWage(for: currency)
    let estimatedMonthlyHours = 162.0
    let estimatedNet = hourlyWage * estimatedMonthlyHours * 0.8
    return CurrencyConfig.format(estimatedNet, currency: currency)
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: CornerRadius.card, style: .continuous)
    VStack(spacing: Spacing.sm) {
      Capsule()
        .fill(Color.tidexTextMuted.opacity(0.2))
        .frame(width: 80, height: Spacing.xs)

      Text(verbatim: amount)
        .font(.tidexAmountLarge)
        .monospacedDigit()
        .foregroundStyle(Color.tidexBlueText)
        .lineLimit(1)
        .minimumScaleFactor(0.65)
        .contentTransition(.opacity)
        .motionAnimation(.feedback, value: amount, reduceMotion: reduceMotion)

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

/// The chevron pill that leaves a pre-auth or auth screen for the previous page.
struct PreAuthBackButton: View {
  let action: () -> Void

  var body: some View {
    Button {
      Haptics.play(.light)
      action()
    } label: {
      Image(systemName: "chevron.backward")
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityHidden(true)
        .frame(width: 46, height: 34)
        .background(Color.tidexSurfaceSecondary)
        .clipShape(Capsule())
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.commonBack))
    .accessibilityIdentifier("auth.back")
  }
}
