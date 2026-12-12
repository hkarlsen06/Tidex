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
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var copyCount = 0
  private var didCopy: Bool { copyCount > 0 }

  var body: some View {
    ScrollView {
      VStack(spacing: Spacing.xl) {
        hero
        assistantCards
        serverAddress
        accessNote
      }
      .tidexContainerMargins()
      .padding(.top, Spacing.lg)
      .padding(.bottom, Spacing.xl)
    }
    .background(TidexAppBackground())
    .navigationTitle(String(localized: .settingsConnectAILabel))
    .navigationBarTitleDisplayMode(.inline)
    .scrollBounceBehavior(.basedOnSize)
    .modifier(SettingsCopyFeedback(copyCount: $copyCount))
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
    AIAssistantCards {
      ForEach(AIAssistant.allCases, id: \.self, content: card)
    }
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
          pillTitle: .settingsConnectAICopyAddressButton,
          pillSystemImage: "doc.on.doc",
          pillStyle: .secondary,
          didCopy: didCopy
        )
      }
      .buttonStyle(TidexPressStyle())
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
            .fixedSize(horizontal: false, vertical: true)
          Image(systemName: didCopy ? "checkmark" : "doc.on.doc")
            .font(.tidexFootnoteStrong)
            .foregroundStyle(Color.tidexBlueText)
            .frame(minWidth: 24, minHeight: 24)
            .contentTransition(reduceMotion ? .identity : .symbolEffect(.replace))
            .accessibilityHidden(true)
        }
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.xsm)
        .frame(minHeight: 44)
        .background(Color.tidexSurfacePrimary, in: AIAssistantCardLabel.pillShape)
        .contentShape(AIAssistantCardLabel.pillShape)
      }
      .buttonStyle(TidexPressStyle())
      .accessibilityLabel(
        String(localized: didCopy ? .settingsConnectAICopied : .settingsConnectAICopyAddress)
      )
      .accessibilityValue(Text(verbatim: AIAssistant.serverURL.absoluteString))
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
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
      }
    }
    .font(.tidexFootnote)
  }

  private func copyServerURL() {
    UIPasteboard.general.string = AIAssistant.serverURL.absoluteString
    copyCount += 1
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
