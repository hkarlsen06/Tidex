import SwiftUI

/// Code entry for the confirmation email sent at signup.
/// Mirrors `LoginCodeForm` and reuses `OTPInputField`.
internal struct EmailVerificationForm: View {
  @Bindable internal var viewModel: SignupViewModel
  @Environment(\.scenePhase) private var scenePhase

  internal var body: some View {
    VStack(spacing: Spacing.lg) {
      instructions

      OTPInputField(
        code: $viewModel.otpCode,
        error: viewModel.fieldErrors.otp,
        onComplete: {
          Task { await viewModel.verifyEmailCode() }
        }
      )

      PrimaryButton(
        title: String(localized: .otpSubmitButton),
        action: {
          Task { await viewModel.verifyEmailCode() }
        },
        isDisabled: viewModel.otpCode.count < SignupViewModel.codeLength
      )

      footerActions
    }
  }

  private var instructions: some View {
    VStack(spacing: Spacing.xs) {
      Text(.signupVerifyTitle)
        .font(.tidexTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)

      Text(String(localized: .signupVerifySubtitle(viewModel.pendingEmail)))
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)

      Text(.signupVerifyHint)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextMuted)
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
    // The timeline redraws the button each second while the cooldown runs, then stops.
    TimelineView(
      AdaptiveTimelineSchedule.countdown(
        until: viewModel.resendAvailableAt,
        paused: scenePhase != .active
      )
    ) { context in
      let remaining = viewModel.resendSecondsRemaining(at: context.date)
      Button(action: {
        Task { await viewModel.resendCode() }
      }) {
        Text(resendTitle(secondsRemaining: remaining))
          .monospacedDigit()
          .font(.tidexSubheadline)
          .foregroundStyle(remaining > 0 ? Color.tidexTextMuted : Color.tidexBlueText)
          .multilineTextAlignment(.center)
          .frame(minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .disabled(remaining > 0 || viewModel.isLoading)
    }
  }

  private func resendTitle(secondsRemaining: Int) -> String {
    if secondsRemaining > 0 {
      return String(localized: .signupVerifyResendIn(secondsRemaining))
    }
    return String(localized: .otpResendCode)
  }

  private var backButton: some View {
    AuthBackLink(title: .signupVerifyBack) { viewModel.cancelEmailVerification() }
  }
}

#Preview {
  let viewModel = SignupViewModel()
  viewModel.showEmailVerification(email: "name@example.com")
  return EmailVerificationForm(viewModel: viewModel)
    .padding()
    .background(Color.tidexBackground)
}

/// The "back" text link under the sign-in forms.
struct AuthBackLink: View {
  let title: LocalizedStringResource
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: Spacing.xxs) {
        Image(systemName: "chevron.backward")
          .font(.tidexCaption)
          .accessibilityHidden(true)
        Text(title)
          .font(.tidexSubheadline)
      }
      .foregroundStyle(Color.tidexTextSecondary)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }
}
