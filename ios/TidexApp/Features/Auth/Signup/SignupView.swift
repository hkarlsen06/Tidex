import SwiftUI

/// Main signup screen view with native iOS styling
/// Supports email/password, Google, and Apple sign-up
struct SignupView: View {
  @Bindable var viewModel: SignupViewModel
  let currency: String
  /// The shift saved in the pre-auth demo. The screen then says the account is for saving it.
  var demoShift: PreAuthDemoShift?
  var onNavigateToLogin: (() -> Void)?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var hasPlayedEntrance = false

  private enum ScrollTarget {
    case bottom
  }

  init(
    viewModel: SignupViewModel,
    currency: String = OnboardingCurrencyCarryoverStore.readValidPreferredCurrency()
      ?? OnboardingCurrencyResolver.detectDefaultCurrency(),
    demoShift: PreAuthDemoShift? = nil,
    onNavigateToLogin: (() -> Void)? = nil
  ) {
    self.viewModel = viewModel
    self.currency = currency
    self.demoShift = demoShift
    self.onNavigateToLogin = onNavigateToLogin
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
      if viewModel.step == .form {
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
      viewModel.onNavigateToLogin = onNavigateToLogin
      runEntranceAnimationIfNeeded()
      OnboardingFunnelRecorder.shared.recordPreAuth("signup_screen")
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
        // The code step reshapes the form while the keyboard rises. One animation moves both.
        .motionAnimation(.emphasis, value: viewModel.step, reduceMotion: reduceMotion)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
  }

  private func entranceColumn(scrollProxy: ScrollViewProxy) -> some View {
    VStack(spacing: authSectionSpacing) {
      AuthHeroVisual(
        title: .signupTitle,
        currency: currency,
        subtitle: subtitle
      )
      .padding(.bottom, heroControlsGap)
      .signupEntranceStep(isVisible: hasPlayedEntrance, delay: 0.00)

      if viewModel.errorMessage != nil || viewModel.successMessage != nil {
        messageStack
          .signupEntranceStep(isVisible: hasPlayedEntrance, delay: 0.035)
      }

      inputStepContent(scrollProxy: scrollProxy)
        .signupEntranceStep(isVisible: hasPlayedEntrance, delay: 0.07)

      footerView
        .signupEntranceStep(isVisible: hasPlayedEntrance, delay: 0.105)
    }
  }

  // MARK: - Header Section

  private var subtitle: LocalizedStringResource {
    guard let demoShift else { return .signupSubtitle }
    return demoShift.dates.count > 1 ? .signupDemoShiftMany : .signupDemoShiftOne
  }

  private var restartOnboarding: () -> Void {
    {
      NotificationCenter.default.post(name: .restartPreAuthOnboarding, object: nil)
    }
  }

  private func runEntranceAnimationIfNeeded() {
    guard !hasPlayedEntrance else { return }
    guard !reduceMotion else {
      hasPlayedEntrance = true
      return
    }

    DispatchQueue.main.async {
      hasPlayedEntrance = true
    }
  }

  @ViewBuilder
  private var messageStack: some View {
    VStack(spacing: Spacing.sm) {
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
    switch viewModel.step {
    case .form:
      formStepContent(scrollProxy: scrollProxy)

    case .verifyEmail:
      EmailVerificationForm(viewModel: viewModel)
    }
  }

  private func formStepContent(scrollProxy: ScrollViewProxy) -> some View {
    VStack(spacing: Spacing.md) {
      OAuthButtonsView(
        onGoogleTap: { Task { await viewModel.signUpWithGoogle() } },
        onAppleTap: { Task { await viewModel.signUpWithApple() } },
        isLoading: viewModel.isLoading
      )

      AuthProviderDivider()

      if viewModel.showEmailForm {
        SignupForm(viewModel: viewModel)
      } else {
        revealEmailButton(scrollProxy: scrollProxy)
      }

      // Below every signup option, so it covers Apple, Google and email alike.
      TermsAgreementView()
        .padding(.top, Spacing.xxs)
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
  }

  // MARK: - Footer

  private var authTopSpacing: CGFloat {
    viewModel.showEmailForm ? Spacing.lg : Spacing.sm
  }

  /// Smaller than on login because the subtitle under the title takes that room, so the
  /// screen still fits without scrolling.
  private var heroControlsGap: CGFloat {
    viewModel.showEmailForm || viewModel.step != .form ? 0 : Spacing.sm
  }

  private var authSectionSpacing: CGFloat {
    viewModel.showEmailForm ? Spacing.lg : Spacing.mlg
  }

  private var footerView: some View {
    Button(action: {
      onNavigateToLogin?()
    }) {
      Text(.signupLogin)
        .font(.tidexLabelStrong)
        .foregroundStyle(Color.tidexBlueText)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, Spacing.xxs)
        .frame(maxWidth: .infinity)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }
}

private struct SignupEntranceStepModifier: ViewModifier {
  let isVisible: Bool
  let delay: TimeInterval

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func body(content: Content) -> some View {
    content
      .opacity(isVisible || reduceMotion ? 1 : 0)
      .offset(y: isVisible || reduceMotion ? 0 : Spacing.sm)
      .animation(
        reduceMotion ? nil : .spring(response: 0.30, dampingFraction: 0.86).delay(delay),
        value: isVisible
      )
  }
}

extension View {
  fileprivate func signupEntranceStep(isVisible: Bool, delay: TimeInterval) -> some View {
    modifier(SignupEntranceStepModifier(isVisible: isVisible, delay: delay))
  }
}

// MARK: - Signup Form

/// Email, password, and name form for signup with native iOS styling
struct SignupForm: View {
  @Bindable var viewModel: SignupViewModel
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  /// The name fields share a row and stack when large text would squeeze them.
  private var nameFieldsLayout: AnyLayout {
    dynamicTypeSize >= .xxLarge
      ? AnyLayout(VStackLayout(spacing: Spacing.sm))
      : AnyLayout(HStackLayout(alignment: .top, spacing: Spacing.sm))
  }

  var body: some View {
    VStack(spacing: Spacing.sm) {
      nameFields

      NativeTextField(
        placeholder: String(localized: .signupEmailPlaceholder),
        text: $viewModel.email,
        keyboardType: .emailAddress,
        textContentType: .emailAddress,
        error: viewModel.fieldErrors.email
      )

      NativeSecureField(
        placeholder: String(localized: .signupPasswordPlaceholder),
        text: $viewModel.password,
        error: viewModel.fieldErrors.password,
        onSubmit: {
          Task { await viewModel.signUp() }
        }
      )

      PrimaryButton(
        title: String(localized: .signupSubmitButton),
        action: {
          Task { await viewModel.signUp() }
        }
      )
      .padding(.top, Spacing.xxs)
    }
  }

  private var nameFields: some View {
    nameFieldsLayout {
      NativeTextField(
        placeholder: String(localized: .signupFirstNamePlaceholder),
        text: $viewModel.firstName,
        textContentType: .givenName,
        capitalization: .words,
        error: viewModel.fieldErrors.firstName
      )
      NativeTextField(
        placeholder: String(localized: .signupLastNamePlaceholder),
        text: $viewModel.lastName,
        textContentType: .familyName,
        capitalization: .words,
        error: viewModel.fieldErrors.lastName
      )
    }
  }
}

#Preview {
  SignupView(viewModel: SignupViewModel())
}
