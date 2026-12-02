import SwiftUI

/// How to connect an AI assistant to the Tidex MCP server.
struct ConnectAISettingsView: View {
  private struct Row {
    let title: LocalizedStringResource
    let systemImage: String
  }

  private static let rows = [
    Row(title: .settingsConnectAICapabilitySchedule, systemImage: "calendar"),
    Row(title: .settingsConnectAICapabilityShifts, systemImage: "plus.circle"),
    Row(title: .settingsConnectAICapabilityJobs, systemImage: "briefcase"),
    Row(title: .settingsConnectAICapabilityFriends, systemImage: "person.2"),
  ]

  static let serverURL = ConvexAPI.configuredSiteURL.appending(path: "mcp")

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

  @Environment(\.openURL) private var openURL
  @State private var didCopy = false
  @State private var resetCopyTask: Task<Void, Never>?

  var body: some View {
    Form {
      Group {
        connectSection
        addressSection
        capabilitiesSection
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .tidexListBackground()
    .navigationTitle(String(localized: .settingsConnectAILabel))
    .navigationBarTitleDisplayMode(.inline)
    .onDisappear { resetCopyTask?.cancel() }
  }

  private var connectSection: some View {
    Section {
      ForEach(AIAssistant.allCases, id: \.self) { assistant in
        if let url = connectURL(for: assistant) {
          Button {
            openURL(url)
          } label: {
            Label(String(localized: assistant.connectLabel), systemImage: "arrow.up.forward.app")
              .font(.tidexBodyMedium)
              .foregroundStyle(Color.tidexBlueText)
          }
        }
      }
    }
  }

  private var addressSection: some View {
    Section {
      Button(action: copyServerURL) {
        HStack {
          Text(Self.serverURL.absoluteString)
            .font(.system(.footnote, design: .monospaced))
            .foregroundStyle(Color.tidexTextPrimary)
          Spacer()
          Image(systemName: didCopy ? "checkmark" : "doc.on.doc")
            .foregroundStyle(Color.tidexBlueText)
        }
      }
      .accessibilityLabel(
        String(localized: didCopy ? .settingsConnectAICopied : .settingsConnectAICopyAddress)
      )
    } header: {
      Text(.settingsConnectAIOtherAssistantsHeader)
    } footer: {
      Text(
        listings[.chatGPT] == nil
          ? .settingsConnectAIConnectFooter : .settingsConnectAIListedFooter)
    }
  }

  private var capabilitiesSection: some View {
    Section {
      ForEach(Self.rows, id: \.systemImage, content: rowView)
    } header: {
      Text(.settingsConnectAICapabilitiesHeader)
    } footer: {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Text(.settingsConnectAICapabilitiesFooter)
        if let privacyURL {
          Link(destination: privacyURL) {
            Text(.settingsConnectAIPrivacyLink)
              .foregroundStyle(Color.tidexBlueText)
          }
        }
      }
    }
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

  private func rowView(_ row: Row) -> some View {
    Label {
      Text(row.title)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
    } icon: {
      Image(systemName: row.systemImage)
        .foregroundStyle(Color.tidexTextSecondary)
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
