// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface no_magic_numbers
import Foundation
import os.log

private let logger = Logger(subsystem: "no.tidex.app", category: "AppGate")

/// Blocks the app while `app-config.json` on tidex.no says this version is too old
/// or the backend is down for maintenance. The file also carries the links to Tidex's
/// listings in the AI assistants' connector directories.
/// If the file can't be fetched, the app keeps the last answer, so an outage of tidex.no never locks anyone out.
@MainActor
@Observable
final class AppGate {
  static let shared = AppGate()

  private(set) var block: AppGateBlock?
  private(set) var aiListings: [AIAssistant: URL] = [:]
  private var refreshTask: Task<Void, Never>?

  private let appVersion =
    Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"

  func refresh() async {
    if let refreshTask {
      await refreshTask.value
      return
    }
    let task = Task { await fetchConfiguration() }
    refreshTask = task
    await task.value
    refreshTask = nil
  }

  private func fetchConfiguration() async {
    let request = URLRequest(
      url: APIConfiguration.appConfigURL,
      cachePolicy: .reloadIgnoringLocalCacheData,
      timeoutInterval: 10
    )
    do {
      let (data, response) = try await URLSession.shared.data(for: request)
      guard (response as? HTTPURLResponse)?.statusCode == 200 else {
        logger.warning("app-config.json returned non-200 status")
        return
      }
      let config = try JSONDecoder().decode(AppGateConfig.self, from: data)
      block = AppGateConfig.block(
        for: config, appVersion: appVersion, prefersNorwegian: Self.prefersNorwegian)
      aiListings = config.aiListings
    } catch {
      logger.warning("Failed to fetch app-config.json: \(error.localizedDescription)")
    }
  }

  /// Nynorsk readers get the Norwegian text too, which is closer to theirs than English.
  private static var prefersNorwegian: Bool {
    let language = Bundle.main.preferredLocalizations.first ?? "en"
    return ["nb", "nn", "no"].contains { language.hasPrefix($0) }
  }
}

enum AppGateBlock: Equatable {
  case updateRequired
  /// `message` is the operator's own text, or nil for the standard one.
  case maintenance(message: String?)
}

/// The contents of `marketing/public/app-config.json`. Every field is optional so the file can grow.
struct AppGateConfig: Decodable, Equatable {
  var minimumVersion: String?
  var maintenance: Bool?
  /// Shown on the maintenance screen instead of the standard text. Older builds ignore it.
  var maintenanceMessage: MaintenanceMessage?
  /// Raw `aiListings` values. Read them through `aiListings`, which drops unsafe links.
  var rawAIListings: [String: String]?

  var aiListings: [AIAssistant: URL] { AIAssistant.listings(from: rawAIListings) }

  enum CodingKeys: String, CodingKey {
    case minimumVersion, maintenance, maintenanceMessage
    case rawAIListings = "aiListings"
  }

  init(
    minimumVersion: String? = nil, maintenance: Bool? = nil,
    maintenanceMessage: MaintenanceMessage? = nil, rawAIListings: [String: String]? = nil
  ) {
    self.minimumVersion = minimumVersion
    self.maintenance = maintenance
    self.maintenanceMessage = maintenanceMessage
    self.rawAIListings = rawAIListings
  }

  /// A malformed `maintenanceMessage` or `aiListings` must never fail the whole decode, or the update and
  /// maintenance gate would go silent.
  init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    minimumVersion = try container.decodeIfPresent(String.self, forKey: .minimumVersion)
    maintenance = try container.decodeIfPresent(Bool.self, forKey: .maintenance)
    maintenanceMessage = try? container.decodeIfPresent(
      MaintenanceMessage.self, forKey: .maintenanceMessage)
    rawAIListings = try? container.decodeIfPresent([String: String].self, forKey: .rawAIListings)
  }

  /// A too-old app gets the update screen even during maintenance, since it can't use the backend afterwards.
  static func block(for config: Self, appVersion: String, prefersNorwegian: Bool) -> AppGateBlock? {
    if let minimumVersion = config.minimumVersion,
      isVersion(appVersion, olderThan: minimumVersion)
    {
      return .updateRequired
    }
    guard config.maintenance == true else { return nil }
    return .maintenance(
      message: config.maintenanceMessage?.text(prefersNorwegian: prefersNorwegian))
  }

  /// Compares dotted versions number by number, treating missing parts as 0, so "3.0" equals "3.0.0".
  static func isVersion(_ version: String, olderThan minimum: String) -> Bool {
    let lhs = version.split(separator: ".").map { Int($0) ?? 0 }
    let rhs = minimum.split(separator: ".").map { Int($0) ?? 0 }
    for index in 0..<max(lhs.count, rhs.count) {
      let left = index < lhs.count ? lhs[index] : 0
      let right = index < rhs.count ? rhs[index] : 0
      if left != right { return left < right }
    }
    return false
  }
}

/// The operator's maintenance text in English and Norwegian Bokmål. Other languages get the English text.
struct MaintenanceMessage: Decodable, Equatable {
  var en: String?
  var nb: String?

  init(en: String? = nil, nb: String? = nil) {
    self.en = en
    self.nb = nb
  }

  /// A text that isn't a string counts as missing, so the other language can still show.
  init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    en = try? container.decodeIfPresent(String.self, forKey: .en)
    nb = try? container.decodeIfPresent(String.self, forKey: .nb)
  }

  private enum CodingKeys: String, CodingKey { case en, nb }

  /// The text in the reader's language, else the other one, else nil when neither has any words.
  func text(prefersNorwegian: Bool) -> String? {
    let texts = prefersNorwegian ? [nb, en] : [en, nb]
    return texts.lazy.compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
      .first { !$0.isEmpty }
  }
}
