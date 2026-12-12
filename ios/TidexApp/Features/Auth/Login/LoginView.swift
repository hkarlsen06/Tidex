import SwiftUI

/// Main login screen view with native iOS styling
/// Supports email/password, Google, and Apple sign-in
struct LoginView: View {
  @Bindable var viewModel: LoginViewModel
  let currency: String
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  private enum ScrollTarget {
    case bottom
  }

  // Navigation callbacks
  var onNavigateToSignup: (() -> Void)?
  var onNavigateToResetPassword: (() -> Void)?

  init(
    viewModel: LoginViewModel,
    currency: String = OnboardingCurrencyCarryoverStore.readValidPreferredCurrency()
      ?? OnboardingCurrencyResolver.detectDefaultCurrency(),
    onNavigateToSignup: (() -> Void)? = nil,
    onNavigateToResetPassword: (() -> Void)? = nil
  ) {
    self.viewModel = viewModel
    self.currency = currency
    self.onNavigateToSignup = onNavigateToSignup
    self.onNavigateToResetPassword = onNavigateToResetPassword
  }

  var body: some View {
    GeometryReader { geometry in
      ZStack {
        Color.tidexBackground
          .ignoresSafeArea()

        scrollContent(geometry: geometry)
      }
    }
    // The same top-left spot as on the demo screen, so the button stays put between them.
    .overlay(alignment: .topLeading) {
      if viewModel.currentStep == .input {
        PreAuthBackButton(action: restartOnboarding)
          .padding(.horizontal, Spacing.sm)
          .transition(.opacity)
      }
    }
    .loading(viewModel.isLoading)
    .onTapGesture {
      UIApplication.shared.sendAction(
        #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
    .onAppear {
      OnboardingFunnelRecorder.shared.recordPreAuth("login_screen")
    }
  }

  private func scrollContent(geometry: GeometryProxy) -> some View {
    ScrollViewReader { scrollProxy in
      ScrollView {
        VStack(spacing: 0) {
          Spacer(minLength: authTopSpacing)

          entranceColumn(scrollProxy: scrollProxy)
            .frame(maxWidth: 420)
            .padding(.horizontal, dynamicTypeSize.isAccessibilitySize ? Spacing.md : Spacing.xl)
            .padding(.bottom, Spacing.lg)
            .frame(maxWidth: .infinity)

          Color.clear
            .frame(height: 0)
            .id(ScrollTarget.bottom)
          Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity)
        .frame(minHeight: geometry.size.height)
        // The code step reshapes the hero while the keyboard rises. One animation moves both.
        .motionAnimation(.emphasis, value: viewModel.currentStep, reduceMotion: reduceMotion)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
  }

  private func entranceColumn(scrollProxy: ScrollViewProxy) -> some View {
    VStack(spacing: authSectionSpacing) {
      AuthHeroVisual(
        title: .loginTitle,
        currency: currency
      )
      .padding(.bottom, heroControlsGap)

      if viewModel.accountCreationPromptMessage != nil || viewModel.errorMessage != nil
        || viewModel.successMessage != nil
      {
        messageStack
      }

      VStack(spacing: Spacing.lg) {
        switch viewModel.currentStep {
        case .input:
          inputStepContent(scrollProxy: scrollProxy)

        case .otp:
          LoginCodeForm(viewModel: viewModel)
        }
      }

      if viewModel.currentStep == .input {
        LoginFooterLinks(
          onCreateAccount: { onNavigateToSignup?() },
          onForgotPassword: { onNavigateToResetPassword?() }
        )
      }
    }
  }

  private var restartOnboarding: () -> Void {
    {
      NotificationCenter.default.post(name: .restartPreAuthOnboarding, object: nil)
    }
  }

  @ViewBuilder
  private var messageStack: some View {
    VStack(spacing: Spacing.sm) {
      if let prompt = viewModel.accountCreationPromptMessage {
        AccountCreationPromptCard(
          message: prompt,
          onDismiss: { viewModel.accountCreationPromptMessage = nil },
          onCreateAccount: { onNavigateToSignup?() }
        )
      }

      if let error = viewModel.errorMessage {
        ErrorBanner(
          message: error,
          onDismiss: { viewModel.errorMessage = nil }
        )
      }

      if let success = viewModel.successMessage {
        SuccessBanner(
          message: success,
          onDismiss: { viewModel.successMessage = nil }
        )
      }
    }
  }

  // MARK: - Input Step Content

  @ViewBuilder
  private func inputStepContent(scrollProxy: ScrollViewProxy) -> some View {
    VStack(spacing: Spacing.md) {
      // OAuth buttons
      OAuthButtonsView(
        onGoogleTap: { Task { await viewModel.signInWithGoogle() } },
        onAppleTap: { Task { await viewModel.signInWithApple() } },
        isLoading: viewModel.isLoading
      )

      // Divider
      AuthProviderDivider()

      // Email form or reveal button
      if viewModel.showEmailForm {
        emailFormSection
      } else {
        revealEmailButton(scrollProxy: scrollProxy)
      }
    }
  }

  // MARK: - Email Form Section

  private var emailFormSection: some View {
    VStack(spacing: Spacing.md) {
      credentialFields

      // The screen's loading overlay is the progress indicator.
      PrimaryButton(
        title: String(localized: .loginSubmitButton),
        action: {
          Task { await viewModel.signIn() }
        }
      )
    }
  }

  private var credentialFields: some View {
    VStack(spacing: Spacing.sm) {
      // Email field
      NativeTextField(
        placeholder: String(localized: .signupEmailPlaceholder),
        text: $viewModel.email,
        keyboardType: .emailAddress,
        textContentType: .emailAddress,
        error: viewModel.fieldErrors.email
      )
      .accessibilityIdentifier("login.email-or-phone")

      // Password field
      NativeSecureField(
        placeholder: String(localized: .loginPasswordPlaceholder),
        text: $viewModel.password,
        error: viewModel.fieldErrors.password,
        onSubmit: {
          Task { await viewModel.signIn() }
        }
      )
    }
  }

  // MARK: - Reveal Email Button

  private func revealEmailButton(scrollProxy: ScrollViewProxy) -> some View {
    AuthEmailButton {
      MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
        viewModel.showEmailForm = true
      }
      DispatchQueue.main.async {
        MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
          scrollProxy.scrollTo(ScrollTarget.bottom, anchor: .bottom)
        }
      }
    }
    .accessibilityIdentifier("login.reveal-email")
  }

  // MARK: - Footer

  private var authTopSpacing: CGFloat {
    viewModel.showEmailForm || viewModel.currentStep != .input ? Spacing.lg : Spacing.sm
  }

  private var heroControlsGap: CGFloat {
    viewModel.showEmailForm || viewModel.currentStep != .input ? 0 : Spacing.lg
  }

  private var authSectionSpacing: CGFloat {
    viewModel.showEmailForm || viewModel.currentStep != .input ? Spacing.lg : Spacing.mlg
  }

}

#Preview {
  LoginView(viewModel: LoginViewModel())
}
