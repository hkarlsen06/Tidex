import Foundation
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "TariffVersionService")

// MARK: - Tariff Version Service

/// Service for fetching tariff types and versions from Convex
/// Tariff data is relatively static, so aggressive caching is used.
/// The last successful fetch is also saved to disk, so lists still load offline and after a relaunch.
actor TariffVersionService {
  static let shared = TariffVersionService()

  /// Shape of the JSON file in Application Support.
  private struct DiskCache: Codable {
    var types: [TariffType]?
    var versions: [String: [TariffVersion]] = [:]
  }

  typealias FetchTypes = @Sendable () async throws -> [TariffType]
  typealias FetchVersions = @Sendable (_ tariffType: String) async throws -> [TariffVersion]

  // MARK: - Cache

  private var cachedTypes: [TariffType]?

  /// Cached tariff versions keyed by tariff_type_id
  private var cachedVersions: [String: [TariffVersion]] = [:]

  private var typesCacheTimestamp: Date?

  /// Cache timestamp for versions (per tariff type)
  private var versionsCacheTimestamp: [String: Date] = [:]

  /// Cache validity duration (24 hours - tariff data rarely changes)
  private let cacheValiditySeconds: TimeInterval = 24 * 60 * 60

  private let cacheURL: URL?
  private let fetchTypes: FetchTypes
  private let fetchVersions: FetchVersions

  init(
    cacheURL: URL? = TariffVersionService.defaultCacheURL,
    fetchTypes: @escaping FetchTypes = TariffVersionService.remoteTypes,
    fetchVersions: @escaping FetchVersions = TariffVersionService.remoteVersions
  ) {
    self.cacheURL = cacheURL
    self.fetchTypes = fetchTypes
    self.fetchVersions = fetchVersions

    // Disk data has no timestamp, so it counts as expired: the next call tries the network
    // first and only falls back to the disk copy when that fails.
    if let cacheURL,
      let data = try? Data(contentsOf: cacheURL),
      let disk = try? JSONDecoder().decode(DiskCache.self, from: data)
    {
      cachedTypes = disk.types
      cachedVersions = disk.versions
    }
  }

  // MARK: - Remote

  nonisolated static let defaultCacheURL: URL? = FileManager.default
    .urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
    .appendingPathComponent("TariffCache-2026-11.json")

  private struct CatalogueArgs: Encodable, Sendable {
    let catalogueRevision = "2026-11"
    enum CodingKeys: String, CodingKey { case catalogueRevision = "catalogue_revision" }
  }

  private struct VersionsArgs: Encodable, Sendable {
    let tariffType: String
    let catalogueRevision = "2026-11"
    enum CodingKeys: String, CodingKey {
      case tariffType = "tariff_type"
      case catalogueRevision = "catalogue_revision"
    }
  }

  nonisolated static let remoteTypes: FetchTypes = {
    #if DEBUG
      if TariffCatalogueFixture.enabled { return try TariffCatalogueFixture.load().types }
    #endif
    return try await ConvexAPI.app.query("tariffs:types", CatalogueArgs())
  }

  nonisolated static let remoteVersions: FetchVersions = { tariffType in
    #if DEBUG
      if TariffCatalogueFixture.enabled {
        return try TariffCatalogueFixture.load().versions.filter { $0.tariff_type_id == tariffType }
          .sorted { $0.effective_date > $1.effective_date }
      }
    #endif
    return try await ConvexAPI.app.query("tariffs:versions", VersionsArgs(tariffType: tariffType))
  }

  /// The newest version that is effective on `date`. ISO dates compare as strings.
  nonisolated static func applicableVersion(in versions: [TariffVersion], on date: String)
    -> TariffVersion?
  {
    guard
      let version = versions.filter({ $0.effective_date <= date })
        .max(by: { $0.effective_date < $1.effective_date }), version.isApplicable(on: date)
    else { return nil }
    return version
  }

  private func persist() {
    guard let cacheURL else { return }
    do {
      try FileManager.default.createDirectory(
        at: cacheURL.deletingLastPathComponent(), withIntermediateDirectories: true)
      let data = try JSONEncoder().encode(DiskCache(types: cachedTypes, versions: cachedVersions))
      try data.write(to: cacheURL, options: .atomic)
    } catch {
      logger.error("Failed to save tariff cache: \(error.localizedDescription)")
    }
  }

  // MARK: - Public API

  /// Fetch all available tariff types
  /// - Returns: Array of tariff types
  /// - Throws: Error if the request fails
  func getTariffTypes() async throws -> [TariffType] {
    if let cached = cachedTypes,
      let timestamp = typesCacheTimestamp,
      Date().timeIntervalSince(timestamp) < cacheValiditySeconds
    {
      logger.debug("Returning cached tariff types (\(cached.count) items)")
      return cached
    }

    logger.info("Fetching tariff types from server")

    do {
      let types = try await fetchTypes()

      cachedTypes = types
      typesCacheTimestamp = Date()
      persist()

      logger.info("Fetched \(types.count) tariff types")
      return types
    } catch {
      logger.error("Failed to fetch tariff types: \(error.localizedDescription)")

      // Return cached data if available, even if expired
      if let cached = cachedTypes {
        logger.warning("Returning stale cached tariff types due to error")
        return cached
      }

      throw error
    }
  }

  /// Fetch all versions for a specific tariff type
  /// - Parameter tariffType: The tariff type ID (e.g., "hk_retail")
  /// - Returns: Array of tariff versions, ordered by effective_date descending
  /// - Throws: Error if the request fails
  func getTariffVersions(tariffType: String) async throws -> [TariffVersion] {
    if let cached = cachedVersions[tariffType],
      let timestamp = versionsCacheTimestamp[tariffType],
      Date().timeIntervalSince(timestamp) < cacheValiditySeconds
    {
      logger.debug("Returning cached tariff versions for \(tariffType) (\(cached.count) items)")
      return cached
    }

    logger.info("Fetching tariff versions for \(tariffType) from server")

    do {
      let versions = try await fetchVersions(tariffType)

      cachedVersions[tariffType] = versions
      versionsCacheTimestamp[tariffType] = Date()
      persist()

      logger.info("Fetched \(versions.count) tariff versions for \(tariffType)")
      return versions
    } catch {
      logger.error(
        "Failed to fetch tariff versions for \(tariffType): \(error.localizedDescription)")

      // Return cached data if available, even if expired
      if let cached = cachedVersions[tariffType] {
        logger.warning("Returning stale cached tariff versions for \(tariffType) due to error")
        return cached
      }

      throw error
    }
  }

  /// Fetch the applicable tariff version for a specific date
  /// - Parameters:
  ///   - tariffType: The tariff type ID (e.g., "hk_retail")
  ///   - date: ISO date string (YYYY-MM-DD) to find the version for
  /// - Returns: The applicable tariff version, or nil if none found
  /// - Throws: Error if the request fails
  func getTariffVersionForDate(tariffType: String, date: String) async throws -> TariffVersion? {
    Self.applicableVersion(in: try await getTariffVersions(tariffType: tariffType), on: date)
  }

  /// Get the latest (most recent) tariff version for a tariff type
  /// - Parameter tariffType: The tariff type ID (e.g., "hk_retail")
  /// - Returns: The most recent tariff version, or nil if none found
  /// - Throws: Error if the fetch fails
  func getLatestTariffVersion(tariffType: String) async throws -> TariffVersion? {
    let versions = try await getTariffVersions(tariffType: tariffType)

    // Versions are ordered by effective_date descending, so first is latest
    let date = Date().toISODateString()
    guard let latest = Self.applicableVersion(in: versions, on: date) else {
      logger.info("No tariff versions found for \(tariffType)")
      return nil
    }

    logger.debug(
      "Latest tariff version for \(tariffType): \(latest.id) (effective \(latest.effective_date))")
    return latest
  }

  /// Check if the cache is valid for tariff types
  var hasValidTypesCache: Bool {
    guard let timestamp = typesCacheTimestamp else { return false }
    return Date().timeIntervalSince(timestamp) < cacheValiditySeconds
  }
}
