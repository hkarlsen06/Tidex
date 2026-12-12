import SwiftUI

/// Sheet that asks for a new email address, then for the code Clerk emailed to it.
struct ProfileEmailChangeSheet: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Bindable var viewModel: ProfileSettingsViewModel

  var body: some View {
    NavigationStack {
      Group {
        if viewModel.awaitingEmailCode {
          emailCodeForm
        } else {
          emailChangeForm
        }
      }
      .navigationTitle(String(localized: .profileEmailChangeTitle))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .commonCancel)) {
            viewModel.resetEmailChangeState()
          }
        }
      }
    }
    .presentationDetents(dynamicTypeSize.isAccessibilitySize ? [.large] : [.medium, .large])
  }

  private var emailChangeForm: some View {
    Form {
      Group {
        Section {
          currentEmailRow
        }

        Section {
          TextField(
            tidexPrompt: String(localized: .profileEmailChangeNewEmailPlaceholder),
            text: $viewModel.newEmail
          )
          .keyboardType(.emailAddress)
          .textContentType(.emailAddress)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .accessibilityLabel(Text(.profileEmailChangeNewEmailLabel))
          .modifier(SettingsFormField(hasError: viewModel.errorMessage != nil))
        } header: {
          Text(.profileEmailChangeNewEmailLabel)
        } footer: {
          fieldFooter
        }

        Section {
          emailChangeSendButton
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .adaptiveContentWidth()
    .tidexListBackground()
  }

  @ViewBuilder
  private var fieldFooter: some View {
    if let error = viewModel.errorMessage {
      Text(error)
        .foregroundStyle(Color.tidexError)
        .announcesToVoiceOver(error)
    } else if !viewModel.awaitingEmailCode {
      Text(.profileEmailChangeCodeInstructions)
    }
  }

  private var currentEmailRow: some View {
    TidexValueRow {
      Text(.profileEmailChangeCurrentEmailLabel)
    } value: {
      Text(viewModel.email)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .accessibilityElement(children: .combine)
  }

  private var emailChangeSendButton: some View {
    SettingsFormButton(
      title: .profileEmailChangeSendConfirmation,
      busyTitle: .profileEmailChangeSending,
      isBusy: viewModel.isChangingEmail,
      isEnabled: !viewModel.newEmail.isEmpty
    ) {
      Task { await viewModel.initiateEmailChange() }
    }
  }

  private var emailCodeForm: some View {
    Form {
      Group {
        Section {
          TextField(
            tidexPrompt: String(localized: .profileEmailChangeCodePlaceholder),
            text: $viewModel.emailCode
          )
          .keyboardType(.numberPad)
          .textContentType(.oneTimeCode)
          .monospacedDigit()
          .accessibilityLabel(Text(.profileEmailChangeCodePlaceholder))
          .modifier(SettingsFormField(hasError: viewModel.errorMessage != nil))
        } header: {
          Text(String(localized: .otpSubtitle(viewModel.newEmail)))
        } footer: {
          fieldFooter
        }

        Section {
          SettingsFormButton(
            title: .otpSubmitButton,
            isBusy: viewModel.isChangingEmail,
            isEnabled: !viewModel.emailCode.isEmpty
          ) {
            Task { await viewModel.confirmEmailChange() }
          }
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .adaptiveContentWidth()
    .tidexListBackground()
  }
}
