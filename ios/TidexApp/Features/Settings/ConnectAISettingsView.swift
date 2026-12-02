import SwiftUI

/// How to connect an AI assistant to the Tidex MCP server.
struct ConnectAISettingsView: View {
  /// What tapping an assistant's card does.
  private enum CardAction {
    case connect(URL)
    /// The assistant has no link to open, so the user adds the server address by hand.
    case copyAddress
  }

  static let serverURL = ConvexAPI.configuredSiteURL.appending(path: "mcp")

  /// The address with zero-width spaces where it may wrap, so large text breaks it at a dot
  /// instead of adding a hyphen that is not part of the address.
  private static let wrappableServerAddress = serverURL.absoluteString
    .replacingOccurrences(of: "//", with: "//\u{200B}")
    .replacingOccurrences(of: ".", with: "\u{200B}.")

  static var claudeConnectorURL: URL? {
    // Claude reads the connector address from one query value. `URLComponents.queryItems`
    // leaves ":" and "/" unencoded, so the value is encoded by hand.
    var allowed = CharacterSet.alphanumerics
    allowed.insert(charactersIn: "-._~")
    guard
      let value = serverURL.absoluteString.addingPercentEncoding(withAllowedCharacters: allowed)
    else { return nil }
    return URL(
      string:
        "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Tidex&connectorUrl=\(value)"
    )
  }

  private var privacyURL: URL? {
    URL(string: "\(TermsVersion.baseURL)/\(Locale.current.urlLanguageCode)/privacy")
  }

  private let listingsOverride: [AIAssistant: URL]?

  /// `listings` replaces the links from `app-config.json`, for previews.
  init(listings: [AIAssistant: URL]? = nil) {
    listingsOverride = listings
  }

  private var listings: [AIAssistant: URL] { listingsOverride ?? AppGate.shared.aiListings }

  private func connectURL(for assistant: AIAssistant) -> URL? {
    if let listing = listings[assistant] { return listing }
    return assistant == .claude ? Self.claudeConnectorURL : nil
  }

  private func action(for assistant: AIAssistant) -> CardAction {
    connectURL(for: assistant).map(CardAction.connect) ?? .copyAddress
  }

  @Environment(\.openURL) private var openURL
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .title3) private var scaledLogoSize: CGFloat = 36
  private var logoSize: CGFloat { min(scaledLogoSize, 56) }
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
      .padding(.horizontal, Spacing.md)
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
        VStack(spacing: Spacing.xs) {
          promptBubble(.settingsConnectAIExamplePromptSchedule, edge: .leading)
          promptBubble(.settingsConnectAIExamplePromptAddShift, edge: .trailing)
        }
        .padding(.horizontal, Spacing.md)
      }

      Text(.settingsConnectAIHeroTitle)
        .font(.tidexScreenTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)
    }
  }

  /// An example request, drawn as a chat bubble that hangs from `edge`.
  private func promptBubble(_ text: LocalizedStringResource, edge: HorizontalEdge) -> some View {
    let tail = CornerRadius.xxs
    let round = CornerRadius.bubble
    return Text(text)
      .font(.tidexBody)
      .foregroundStyle(Color.tidexTextPrimary)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xsm)
      .background(
        Color.tidexSurfacePrimary,
        in: UnevenRoundedRectangle(
          topLeadingRadius: round,
          bottomLeadingRadius: edge == .leading ? tail : round,
          bottomTrailingRadius: edge == .trailing ? tail : round,
          topTrailingRadius: round
        )
      )
      .frame(maxWidth: .infinity, alignment: edge == .leading ? .leading : .trailing)
      .padding(edge == .leading ? .trailing : .leading, Spacing.xl)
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
      Button {
        openURL(url)
      } label: {
        cardBody(for: assistant) {
          pill(
            .settingsConnectAIConnect, systemImage: "arrow.up.right",
            text: .tidexTextOnBrand, fill: .tidexBlue)
        }
      }
      .buttonStyle(.plain)
      .accessibilityLabel(String(localized: assistant.connectLabel))
    case .copyAddress:
      Button(action: copyServerURL) {
        cardBody(for: assistant, caption: .settingsConnectAICustomConnector) {
          pill(
            didCopy ? .settingsConnectAICopied : .settingsConnectAICopyAddressButton,
            systemImage: didCopy ? "checkmark" : "doc.on.doc",
            text: .tidexBlueText, fill: .tidexBlue.opacity(0.16))
        }
      }
      .buttonStyle(.plain)
    }
  }

  private func cardBody(
    for assistant: AIAssistant, caption: LocalizedStringResource? = nil,
    @ViewBuilder action: () -> some View
  ) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      // The file is drawn larger than its slot when it has clear space built in, so both marks
      // show at the same size.
      Image(assistant.logoName)
        .resizable()
        .scaledToFit()
        .frame(
          width: logoSize / assistant.logoFillFraction,
          height: logoSize / assistant.logoFillFraction
        )
        .frame(width: logoSize, height: logoSize)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(verbatim: assistant.name)
          .font(.tidexTitle)
          .foregroundStyle(Color.tidexTextPrimary)
        if let caption {
          Text(caption)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
        }
      }
      Spacer(minLength: Spacing.xxs)
      action()
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(
      Color.tidexSurfacePrimary, in: RoundedRectangle(cornerRadius: CornerRadius.card)
    )
    .contentShape(RoundedRectangle(cornerRadius: CornerRadius.card))
  }

  /// A capsule at one line of text that keeps its corners when the text wraps.
  private static let pillShape = RoundedRectangle(cornerRadius: CornerRadius.card)

  private func pill(
    _ title: LocalizedStringResource, systemImage: String, text: Color, fill: Color
  ) -> some View {
    // A long translation drops the icon before it wraps.
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xxs) {
        Text(title)
        Image(systemName: systemImage)
          .imageScale(.small)
          .accessibilityHidden(true)
      }
      .lineLimit(1)
      Text(title)
        .lineLimit(1)
      Text(title)
        .multilineTextAlignment(.center)
    }
    .font(.tidexLabelStrong)
    .foregroundStyle(text)
    .padding(.horizontal, Spacing.xs)
    .padding(.vertical, Spacing.xxs)
    .frame(maxWidth: .infinity, minHeight: Spacing.xxl)
    .background(fill, in: Self.pillShape)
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
        .background(Color.tidexSurfacePrimary, in: Self.pillShape)
        .contentShape(Self.pillShape)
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
    UIPasteboard.general.string = Self.serverURL.absoluteString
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
