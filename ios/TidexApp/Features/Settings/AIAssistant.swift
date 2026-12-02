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

  var connectLabel: LocalizedStringResource {
    switch self {
    case .claude: .settingsConnectAIConnectButton
    case .chatGPT: .settingsConnectAIConnectChatGPTButton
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
