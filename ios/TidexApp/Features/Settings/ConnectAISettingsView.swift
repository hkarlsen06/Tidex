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

  @Environment(\.openURL) private var openURL
  @State private var didCopy = false
  @State private var resetCopyTask: Task<Void, Never>?

  var body: some View {
    Form {
      Group {
        connectSection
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
      if let url = Self.claudeConnectorURL {
        Button {
          openURL(url)
        } label: {
          Label(
            String(localized: .settingsConnectAIConnectButton), systemImage: "arrow.up.forward.app"
          )
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexBlueText)
        }
      }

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
    } footer: {
      Text(.settingsConnectAIConnectFooter)
    }
  }

  private var capabilitiesSection: some View {
    Section {
      // One divider-free row, so the list reads as information rather than tappable rows.
      VStack(alignment: .leading, spacing: Spacing.sm) {
        ForEach(Self.rows, id: \.systemImage, content: rowView)
      }
      .padding(.vertical, Spacing.xs)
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
    HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
      Image(systemName: row.systemImage)
        .foregroundStyle(Color.tidexTextSecondary)
        .frame(width: 22)
        .accessibilityHidden(true)
      Text(row.title)
        .foregroundStyle(Color.tidexTextPrimary)
    }
    .font(.tidexBody)
  }
}

#Preview {
  NavigationStack {
    ConnectAISettingsView()
  }
}
