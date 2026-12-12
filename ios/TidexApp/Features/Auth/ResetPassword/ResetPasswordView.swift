import SwiftUI

/// Reset password screen with native iOS styling
/// Step 1: Enter email -> Step 2: Code from the reset email -> Step 3: New password
internal struct ResetPasswordView: View {
  @State private var viewModel: ResetPasswordViewModel
  @ScaledMetric(relativeTo: .title) private var iconSize: CGFloat = 36
  var onNavigateToLogin: (() -> Void)?

  init(
    presentationMode: ResetPasswordViewModel.PresentationMode = .standard,
    onNavigateToLogin: (() -> Void)? = nil
  ) {
    _viewModel = State(
      wrappedValue: ResetPasswordViewModel(presentationMode: presentationMode)
    )
    self.onNavigateToLogin = onNavigateToLogin
  }

  var body: some View {
    GeometryReader { geometry in
      ScrollView {
        VStack(spacing: 0) {
          Spacer(minLength: 60)

          // Header section
          headerSection
            .padding(.bottom, Spacing.xxl)

          stepContent

          Spacer(minLength: 60)

          // Footer - back to login link
          if viewModel.currentStep == .input {
            footerView
              .padding(.bottom, Spacing.xxl)
          }
        }
        .adaptiveFormWidth()
        .frame(minHeight: geometry.size.height)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .background(Color.tidexBackground)
    .loading(viewModel.isLoading)
    .onTapGesture {
      UIApplication.shared.sendAction(
        #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
    .onAppear {
      viewModel.onNavigateToLogin = onNavigateToLogin
    }
  }

  private var stepContent: some View {
    VStack(spacing: Spacing.lg) {
      // Error/Success banners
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

      // Step content
      switch viewModel.currentStep {
      case .input:
        inputStepContent

      case .otp:
        otpStepContent

      case .newPassword:
        newPasswordStepContent
      }
    }
    .padding(.horizontal, Spacing.lg)
  }

  // MARK: - Header Section

  private var headerSection: some View {
    VStack(spacing: Spacing.md) {
      // Key icon for reset password
      ZStack {
        Circle()
          .fill(Color.tidexBlue.opacity(0.1))
          .frame(width: iconSize * 2.2, height: iconSize * 2.2)

        Image(systemName: "key.fill")
          .font(.system(size: iconSize))
          .foregroundStyle(Color.tidexBlueText)
          .accessibilityHidden(true)
      }

      // Title
      Text("Tidex")
        .font(.tidexScreenTitle)
        .foregroundStyle(Color.tidexTextPrimary)
    }
  }

  private func instructions(_ title: LocalizedStringResource, subtitle: LocalizedStringResource)
    -> some View
  {
    VStack(spacing: Spacing.xs) {
      Text(title)
        .font(.tidexTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .accessibilityAddTraits(.isHeader)

      Text(subtitle)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .multilineTextAlignment(.center)
    .fixedSize(horizontal: false, vertical: true)
  }

  // MARK: - Input Step

  private var inputStepContent: some View {
    VStack(spacing: Spacing.lg) {
      instructions(.resetPasswordTitle, subtitle: .resetPasswordEmailSubtitle)

      VStack(spacing: Spacing.md) {
        NativeTextField(
          placeholder: String(localized: .signupEmailPlaceholder),
          text: $viewModel.email,
          keyboardType: .emailAddress,
          textContentType: .emailAddress,
          error: viewModel.fieldErrors.email
        )

        // Hint text
        Text(.resetPasswordCodeHint)
          .font(.tidexFootnote)
          .fixedSize(horizontal: false, vertical: true)
          .foregroundStyle(Color.tidexTextMuted)
          .frame(maxWidth: .infinity, alignment: .leading)

        // Submit button
        PrimaryButton(
          title: String(localized: .resetPasswordSubmitButton),
          action: {
            Task { await viewModel.sendResetCode() }
          },
          isLoading: viewModel.isLoading
        )
      }
    }
  }

  // MARK: - OTP Step

  private var otpStepContent: some View {
    VStack(spacing: Spacing.lg) {
      instructions(.otpTitle, subtitle: .otpSubtitle(viewModel.email))

      // OTP Input
      OTPInputField(
        code: $viewModel.otpCode,
        error: viewModel.fieldErrors.otp,
        onComplete: {
          Task { await viewModel.verifyOTP() }
        }
      )

      // Verify button
      PrimaryButton(
        title: String(localized: .otpSubmitButton),
        action: {
          Task { await viewModel.verifyOTP() }
        },
        isLoading: viewModel.isLoading,
        isDisabled: viewModel.otpCode.count < 6
      )

      codeActions
    }
  }

  private var codeActions: some View {
    VStack(spacing: Spacing.micro) {
      Button(action: {
        Task { await viewModel.resendOTP() }
      }) {
        Text(.otpResendCode)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexBlueText)
          .multilineTextAlignment(.center)
          .frame(minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .disabled(viewModel.isLoading)

      backButton
    }
  }

  // MARK: - New Password Step

  private var newPasswordStepContent: some View {
    VStack(spacing: Spacing.lg) {
      instructions(.resetPasswordNewPasswordTitle, subtitle: .resetPasswordNewPasswordSubtitle)

      VStack(spacing: Spacing.md) {
        newPasswordFields

        // Password hint
        Text(.resetPasswordPasswordHint)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
          .frame(maxWidth: .infinity, alignment: .leading)

        // Submit button
        PrimaryButton(
          title: String(localized: .resetPasswordUpdatePasswordButton),
          action: {
            Task { await viewModel.updatePassword() }
          },
          isLoading: viewModel.isLoading
        )

        if !viewModel.isRecoveryMode {
          backButton
        }
      }
    }
  }

  private var newPasswordFields: some View {
    VStack(spacing: Spacing.sm) {
      NativeSecureField(
        placeholder: String(localized: .resetPasswordNewPasswordPlaceholder),
        text: $viewModel.newPassword,
        error: viewModel.fieldErrors.newPassword
      )

      NativeSecureField(
        placeholder: String(localized: .resetPasswordConfirmPasswordPlaceholder),
        text: $viewModel.confirmPassword,
        error: viewModel.fieldErrors.confirmPassword,
        onSubmit: {
          Task { await viewModel.updatePassword() }
        }
      )
    }
  }

  // MARK: - Back Button

  private var backButton: some View {
    Button(action: {
      viewModel.goBack()
    }) {
      HStack(spacing: Spacing.xxs) {
        Image(systemName: "chevron.backward")
          .font(.tidexCaption)
          .accessibilityHidden(true)
        Text(.commonBack)
          .font(.tidexSubheadline)
      }
      .foregroundStyle(Color.tidexTextSecondary)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }

  // MARK: - Footer

  private var footerView: some View {
    Button(action: {
      onNavigateToLogin?()
    }) {
      HStack(spacing: Spacing.xxs) {
        Image(systemName: "chevron.backward")
          .font(.tidexCaption)
          .accessibilityHidden(true)
        Text(.resetPasswordBackToLogin)
          .font(.tidexSubheadline)
      }
      .foregroundStyle(Color.tidexTextSecondary)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }
}

#Preview {
  ResetPasswordView()
}
