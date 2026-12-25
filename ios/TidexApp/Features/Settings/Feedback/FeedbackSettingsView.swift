import SwiftUI

/// Feedback settings view
/// Allows users to submit feedback and view their feedback history with responses
struct FeedbackSettingsView: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var viewModel = FeedbackSettingsViewModel()

  var body: some View {
    Form {
      Group {
        if let error = viewModel.errorMessage {
          Section {
            ErrorBanner(message: error, onDismiss: { viewModel.clearError() })
          }
        }

        if viewModel.showSuccess {
          successSection
        } else {
          feedbackFormSection
          submitSection
        }

        if !viewModel.feedbackHistory.isEmpty {
          feedbackHistorySection
        } else if viewModel.isLoading {
          ProgressView()
            .accessibilityLabel(Text(.commonLoading))
            .frame(maxWidth: .infinity)
            .listRowBackground(Color.clear)
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .tidexListBackground()
    .navigationTitle(String(localized: .feedbackTitle))
    .navigationBarTitleDisplayMode(.inline)
    .task {
      await viewModel.loadData()
    }
    .reloadOnChange(of: "feedback:mine") { await viewModel.fetchFeedbackHistory() }
  }

  // MARK: - Success

  private var successSection: some View {
    Section {
      Label {
        Text(.feedbackSuccess)
          .foregroundStyle(Color.tidexTextPrimary)
      } icon: {
        Image(systemName: "checkmark.circle.fill")
          .foregroundStyle(Color.tidexSuccess)
      }
      .announcesToVoiceOver(String(localized: .feedbackSuccess))

      Button {
        viewModel.resetSuccess()
      } label: {
        Text(.feedbackSubmitAnother)
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexBlueText)
      }
    }
  }

  // MARK: - Form

  private var feedbackFormSection: some View {
    Section {
      TextField(
        tidexPrompt: String(localized: .feedbackPlaceholder),
        text: $viewModel.message,
        axis: .vertical
      )
      .lineLimit(6...)
      .accessibilityLabel(Text(.feedbackTitle))
      .modifier(SettingsFormField(hasError: viewModel.isOverLimit))
      .disabled(viewModel.isSubmitting)
    } footer: {
      let layout =
        dynamicTypeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
        : AnyLayout(HStackLayout(spacing: Spacing.xs))
      layout {
        if viewModel.isOfflineUnavailable {
          Text(.feedbackOfflineSubmitUnavailable)
        }

        if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 0) }

        HStack(spacing: Spacing.xxs) {
          if viewModel.isOverLimit {
            Image(systemName: "exclamationmark.circle.fill")
              .accessibilityHidden(true)
          }
          Text(viewModel.characterCountText)
            .monospacedDigit()
        }
        .fixedSize(horizontal: !dynamicTypeSize.isAccessibilitySize, vertical: true)
        .foregroundStyle(viewModel.isOverLimit ? Color.tidexError : Color.tidexTextMuted)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
          viewModel.isOverLimit
            ? Text(.settingsAccessibilityFeedbackOverLimit(viewModel.characterCountText))
            : Text(verbatim: viewModel.characterCountText)
        )
      }
    }
  }

  private var submitSection: some View {
    Section {
      PrimaryButton(
        title: String(localized: .feedbackSubmit),
        action: { Task { await viewModel.submitFeedback() } },
        isLoading: viewModel.isSubmitting,
        isDisabled: !viewModel.canSubmit
      )
      .accessibilityValue(viewModel.isSubmitting ? Text(.feedbackSending) : Text(verbatim: ""))
      .listRowInsets(
        EdgeInsets(top: Spacing.xxs, leading: Spacing.xs, bottom: Spacing.xxs, trailing: Spacing.xs)
      )
      .listRowSeparator(.hidden)
      .listRowBackground(Color.clear)
    }
  }

  // MARK: - History

  private var feedbackHistorySection: some View {
    Section {
      ForEach(viewModel.feedbackHistory, id: \.id) { item in
        DisclosureGroup(
          isExpanded: Binding(
            get: { viewModel.expandedItemId == item.id },
            set: { _ in
              MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
                viewModel.toggleExpanded(item.id)
              }
            }
          )
        ) {
          feedbackHistoryDetail(item)
        } label: {
          feedbackHistoryLabel(item)
        }
        .tint(.tidexTextMuted)
      }
    } header: {
      Text(.feedbackHistoryTitle)
    }
  }

  private func feedbackHistoryLabel(_ item: FeedbackItem) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Spacing.xs) {
          historyDate(item)
          historyStatus(item)
        }

        VStack(alignment: .leading, spacing: Spacing.xxs) {
          historyDate(item)
          historyStatus(item)
        }
      }

      Text(item.message)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(dynamicTypeSize.isAccessibilitySize ? 3 : 2)
    }
  }

  private func historyDate(_ item: FeedbackItem) -> some View {
    Text(
      "\(String(localized: .feedbackHistorySubmittedOn)) \(item.formattedDate(locale: Locale.current))"
    )
    .font(.tidexCaptionRegular)
    .monospacedDigit()
    .foregroundStyle(Color.tidexTextMuted)
  }

  private func historyStatus(_ item: FeedbackItem) -> some View {
    Label {
      Text(item.response != nil ? .feedbackHistoryRespondedOn : .feedbackHistoryNoResponse)
    } icon: {
      Image(systemName: item.response != nil ? "checkmark.circle.fill" : "clock")
    }
    .labelStyle(.titleAndIcon)
    .font(.tidexMicro)
    .foregroundStyle(item.response != nil ? Color.tidexSuccess : Color.tidexTextMuted)
  }

  @ViewBuilder
  private func feedbackHistoryDetail(_ item: FeedbackItem) -> some View {
    Text(item.message)
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextPrimary)
      .textSelection(.enabled)

    if let response = item.response {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        HStack(spacing: Spacing.xs) {
          Label(String(localized: .feedbackHistoryResponse), systemImage: "message.fill")
            .font(.tidexFootnoteMedium)

          if let responseDate = item.formattedResponseDate(locale: Locale.current) {
            Text(responseDate)
              .font(.tidexCaptionRegular)
          }
        }
        .foregroundStyle(Color.tidexSuccess)

        Text(response)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextPrimary)
          .textSelection(.enabled)
      }
    }
  }
}

// MARK: - Preview

#Preview {
  NavigationStack {
    FeedbackSettingsView()
  }
}
