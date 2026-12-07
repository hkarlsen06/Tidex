import SwiftUI

/// How to connect an AI assistant to the Tidex MCP server.
struct ConnectAISettingsView: View {
  /// What tapping an assistant's card does.
  private enum CardAction {
    case connect(URL)
    /// The assistant has no link to open, so the user adds the server address by hand.
    case copyAddress
  }

  /// The address with zero-width spaces where it may wrap, so large text breaks it at a dot
  /// instead of adding a hyphen that is not part of the address.
  private static let wrappableServerAddress = AIAssistant.serverURL.absoluteString
    .replacingOccurrences(of: "//", with: "//\u{200B}")
    .replacingOccurrences(of: ".", with: "\u{200B}.")

  private var privacyURL: URL? {
    URL(string: "\(TermsVersion.baseURL)/\(Locale.current.urlLanguageCode)/privacy")
  }

  private let listingsOverride: [AIAssistant: URL]?

  /// `listings` replaces the links from `app-config.json`, for previews.
  init(listings: [AIAssistant: URL]? = nil) {
    listingsOverride = listings
  }

  private var listings: [AIAssistant: URL] { listingsOverride ?? AppGate.shared.aiListings }

  private func action(for assistant: AIAssistant) -> CardAction {
    assistant.connectURL(listings: listings).map(CardAction.connect) ?? .copyAddress
  }

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var didCopy = false
  @State private var resetCopyTask: Task<Void, Never>?

  var body: some View {
    ScrollView {
      VStack(spacing: Spacing.xl) {
        hero
        assistantCards
        serverAddress
        accessNote
      }
      .contentMargins(for: .container, edges: .horizontal)
      .padding(.top, Spacing.lg)
      .padding(.bottom, Spacing.xl)
    }
    .background(TidexAppBackground())
    .navigationTitle(String(localized: .settingsConnectAILabel))
    .navigationBarTitleDisplayMode(.inline)
    .onDisappear { resetCopyTask?.cancel() }
  }

  // MARK: - Hero

  private var hero: some View {
    VStack(spacing: Spacing.lg) {
      // At accessibility text sizes the bubbles would push the assistants off the first screen.
      if !dynamicTypeSize.isAccessibilitySize {
        ConnectAIPromptBubbles()
          .padding(.horizontal, Spacing.md)
      }

      Text(.settingsConnectAIHeroTitle)
        .font(.tidexScreenTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)
    }
  }

  // MARK: - Assistants

  private var assistantCards: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    return layout {
      ForEach(AIAssistant.allCases, id: \.self, content: card)
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  @ViewBuilder
  private func card(for assistant: AIAssistant) -> some View {
    switch action(for: assistant) {
    case .connect(let url):
      AIAssistantConnectButton(assistant: assistant, url: url)
    case .copyAddress:
      Button(action: copyServerURL) {
        AIAssistantCardLabel(
          assistant: assistant,
          caption: .settingsConnectAICustomConnector,
          pillTitle: didCopy ? .settingsConnectAICopied : .settingsConnectAICopyAddressButton,
          pillSystemImage: didCopy ? "checkmark" : "doc.on.doc",
          pillStyle: .secondary
        )
      }
      .buttonStyle(.plain)
    }
  }

  // MARK: - Server address

  private var serverAddress: some View {
    VStack(spacing: Spacing.xs) {
      Text(.settingsConnectAIOtherAssistantsHeader)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
      Button(action: copyServerURL) {
        HStack(spacing: Spacing.xs) {
          Text(verbatim: Self.wrappableServerAddress)
            .font(.tidexMonoCaptionRegular)
            .foregroundStyle(Color.tidexTextPrimary)
          Image(systemName: didCopy ? "checkmark" : "doc.on.doc")
            .font(.tidexFootnoteStrong)
            .foregroundStyle(Color.tidexBlueText)
        }
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.xsm)
        .background(Color.tidexSurfacePrimary, in: AIAssistantCardLabel.pillShape)
        .contentShape(AIAssistantCardLabel.pillShape)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(
        String(localized: didCopy ? .settingsConnectAICopied : .settingsConnectAICopyAddress)
      )
    }
  }

  private var accessNote: some View {
    VStack(spacing: Spacing.xxs) {
      Text(.settingsConnectAIAccessNote)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
      if let privacyURL {
        Link(destination: privacyURL) {
          Text(.settingsConnectAIPrivacyLink)
            .foregroundStyle(Color.tidexBlueText)
        }
      }
    }
    .font(.tidexFootnote)
  }

  private func copyServerURL() {
    UIPasteboard.general.string = AIAssistant.serverURL.absoluteString
    didCopy = true
    resetCopyTask?.cancel()
    resetCopyTask = Task { @MainActor in
      try? await Task.sleep(for: .seconds(2))
      guard !Task.isCancelled else { return }
      didCopy = false
    }
  }
}

#Preview("Not listed") {
  NavigationStack {
    ConnectAISettingsView()
  }
}

#Preview("Listed") {
  NavigationStack {
    ConnectAISettingsView(
      listings: [
        .claude: URL(string: "https://claude.ai/directory/tidex")!,
        .chatGPT: URL(string: "https://chatgpt.com/apps/tidex")!,
      ]
    )
  }
}
