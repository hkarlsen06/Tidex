import Foundation

/// Fixed addresses and identifiers the app uses.
enum APIConfiguration {
  private static func staticURL(_ string: String) -> URL {
    guard let url = URL(string: string) else {
      preconditionFailure("Invalid static URL: \(string)")
    }
    return url
  }

  // MARK: - Marketing Configuration

  /// Public marketing site used for support and legal documents.
  static let marketingBaseURL = staticURL("https://tidex.no")
  static let supportURL = marketingBaseURL.appendingPathComponent("support")
  static let legalVersionURL = marketingBaseURL.appendingPathComponent("legal/version.json")
  /// Minimum app version and maintenance flag, read by `AppGate`.
  static let appConfigURL = marketingBaseURL.appendingPathComponent("app-config.json")
  static let appStoreURL = staticURL("https://apps.apple.com/app/id6757129790")

  // MARK: - App Configuration

  /// App Group identifier for shared storage with widget
  static let appGroupID = "group.no.tidex.app"

  /// Keychain service identifier
  static let keychainService = "no.tidex.app"

  /// UserDefaults key for locale preference
  static let localeKey = "tidex-locale"
}
