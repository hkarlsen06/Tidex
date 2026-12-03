import Foundation

/// An AI assistant that can have a Tidex listing in its connector directory.
enum AIAssistant: CaseIterable {
  case claude
  case chatGPT

  /// The key under `aiListings` in `app-config.json`.
  var configKey: String {
    switch self {
    case .claude: "claude"
    case .chatGPT: "chatgpt"
    }
  }

  /// The only host a listing link may point to.
  var listingHost: String {
    switch self {
    case .claude: "claude.ai"
    case .chatGPT: "chatgpt.com"
    }
  }

  /// The product name, which is the same in every language.
  var name: String {
    switch self {
    case .claude: "Claude"
    case .chatGPT: "ChatGPT"
    }
  }

  /// The mark from the company's own press kit, unchanged.
  var logoName: String {
    switch self {
    case .claude: "ClaudeSpark"
    case .chatGPT: "OpenAIBlossom"
    }
  }

  /// How much of the logo file's width the mark fills. OpenAI's file has clear space around the
  /// Blossom, and Anthropic's Spark reaches the edges of its file.
  var logoFillFraction: CGFloat {
    switch self {
    case .claude: 1
    case .chatGPT: 366.0 / 716.0
    }
  }

  var connectLabel: LocalizedStringResource {
    switch self {
    case .claude: .settingsConnectAIConnectButton
    case .chatGPT: .settingsConnectAIConnectChatGPTButton
    }
  }

  /// The address of the Tidex MCP server, which an assistant connects to.
  static let serverURL = ConvexAPI.configuredSiteURL.appending(path: "mcp")

  /// Opens Claude's form for adding a custom connector, filled in with the Tidex server.
  private static var claudeConnectorURL: URL? {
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

  /// The link that starts connecting Tidex to this assistant: its directory listing from
  /// `listings`, else Claude's custom connector form. Nil when the user must add the server
  /// address by hand.
  func connectURL(listings: [Self: URL]) -> URL? {
    if let listing = listings[self] { return listing }
    return self == .claude ? Self.claudeConnectorURL : nil
  }

  /// An assistant with the link that connects Tidex to it.
  struct ConnectLink: Identifiable {
    let assistant: AIAssistant
    let url: URL

    var id: AIAssistant { assistant }
  }

  /// The assistants that have a link to open.
  static func connectLinks(listings: [Self: URL]) -> [ConnectLink] {
    allCases.compactMap { assistant in
      assistant.connectURL(listings: listings).map { ConnectLink(assistant: assistant, url: $0) }
    }
  }

  /// Keeps only `https` links on the assistant's own host. Anything else is dropped.
  static func listings(from raw: [String: String]?) -> [Self: URL] {
    var listings: [Self: URL] = [:]
    for assistant in allCases {
      guard let value = raw?[assistant.configKey],
        let url = URL(string: value),
        url.scheme == "https",
        url.host() == assistant.listingHost
      else { continue }
      listings[assistant] = url
    }
    return listings
  }
}
