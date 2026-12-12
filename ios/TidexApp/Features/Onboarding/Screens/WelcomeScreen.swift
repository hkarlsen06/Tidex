import SwiftUI

/// The first pre-auth page. It names what Tidex is for and leads to the Add screen demo.
struct WelcomeScreen: View {
  @Binding var currency: String
  let onContinue: () -> Void
  let onLogin: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 44
  @State private var hasAppeared = false

  var body: some View {
    GeometryReader { geometry in
      let usesColumns = geometry.size.width >= 700 && !dynamicTypeSize.isAccessibilitySize

      ScrollView {
        heroContent(usesColumns: usesColumns, availableHeight: geometry.size.height)
          .frame(maxWidth: 820)
          .padding(.horizontal, Spacing.xl)
          .frame(maxWidth: .infinity)
          .padding(.vertical, geometry.size.height < 400 ? Spacing.xs : Spacing.lg)
          .frame(minHeight: geometry.size.height)
      }
      .scrollBounceBehavior(.basedOnSize)
      .clipped()
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .safeAreaInset(edge: .top, spacing: 0) {
      header
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      bottomControls
    }
    .onAppear {
      MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
        hasAppeared = true
      }
    }
  }

  // MARK: - Subviews

  private func heroContent(usesColumns: Bool, availableHeight: CGFloat) -> some View {
    let layout =
      usesColumns
      ? AnyLayout(HStackLayout(spacing: Spacing.huge))
      : AnyLayout(VStackLayout(spacing: availableHeight < 400 ? Spacing.sm : Spacing.huge))
    return layout {
      textContent
      PaycheckPreview(currency: currency)
        .opacity(hasAppeared || reduceMotion ? 1 : 0)
        .offset(y: hasAppeared || reduceMotion ? 0 : Spacing.sm)
    }
    .frame(maxWidth: .infinity)
  }

  private var textContent: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingWelcomeTitle)
        .font(.system(size: titleSize, weight: .semibold))
        .foregroundStyle(Color.tidexTextPrimary)
        .accessibilityAddTraits(.isHeader)

      Text(.onboardingWelcomeSubtitle)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .lineSpacing(Spacing.micro)

      Text(.onboardingWelcomeFree)
        .font(.tidexFootnoteMedium)
        .foregroundStyle(Color.tidexBlueText)
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: 350, alignment: .leading)
  }
}

extension WelcomeScreen {
  private var header: some View {
    HStack(alignment: .center, spacing: Spacing.sm) {
      Image("MarketingAppIcon")
        .resizable()
        .scaledToFit()
        .frame(width: 54, height: 54)
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .accessibilityLabel(Text(verbatim: "Tidex"))

      Spacer(minLength: 0)

      OnboardingCurrencyCapsuleSelector(selectedCurrency: $currency)
        .fixedSize(horizontal: true, vertical: false)
    }
    .frame(maxWidth: AdaptiveMaxWidth.tabContent)
    .frame(maxWidth: .infinity)
    .padding(.horizontal, Spacing.lg)
    .padding(.top, Spacing.lg)
    .padding(.bottom, Spacing.xl)
    .background(Color.tidexBackground)
  }

  private var bottomControls: some View {
    VStack(spacing: Spacing.sm) {
      OnboardingButton(title: String(localized: .commonContinue), action: onContinue)
        .accessibilityIdentifier("onboarding.welcome.continue")

      // Lets returning users go straight to login instead of through the demo.
      Button {
        Haptics.play(.light)
        onLogin()
      } label: {
        Text(.onboardingGetstartedLogin)
          .fixedSize(horizontal: false, vertical: true)
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexBlueText)
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
          .padding(.vertical, Spacing.xxs)
          .frame(minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
    }
    .padding(.horizontal, Spacing.lg)
    .adaptiveContentWidth()
    .padding(.bottom, Spacing.xs)
    .background(Color.tidexBackground)
  }
}

#Preview {
  WelcomeScreen(currency: .constant("kr"), onContinue: {}, onLogin: {})
    .background(Color.tidexBackground)
}
