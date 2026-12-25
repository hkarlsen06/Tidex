import SwiftUI

/// Code entry for the email Clerk sends when a sign-in needs a second factor.
internal struct LoginCodeForm: View {
  @Bindable internal var viewModel: LoginViewModel

  internal var body: some View {
    VStack(spacing: Spacing.lg) {
      instructions

      OTPInputField(
        code: $viewModel.otpCode,
        error: viewModel.fieldErrors.otp,
        onComplete: {
          Task { await viewModel.verifyOTP() }
        }
      )

      PrimaryButton(
        title: String(localized: .otpSubmitButton),
        action: {
          Task { await viewModel.verifyOTP() }
        },
        isDisabled: viewModel.otpCode.count < LoginViewModel.codeLength
      )

      footerActions
    }
  }

  private var instructions: some View {
    VStack(spacing: Spacing.xs) {
      Text(.otpTitle)
        .font(.tidexTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)

      Text(String(localized: .otpSubtitle(viewModel.email)))
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
    }
  }

  private var footerActions: some View {
    VStack(spacing: Spacing.micro) {
      resendButton
      backButton
    }
  }

  private var resendButton: some View {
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
  }

  private var backButton: some View {
    AuthBackLink(title: .otpBackToLogin) { viewModel.backToInput() }
  }
}

#Preview {
  LoginCodeForm(viewModel: LoginViewModel())
    .padding()
    .background(Color.tidexBackground)
}
