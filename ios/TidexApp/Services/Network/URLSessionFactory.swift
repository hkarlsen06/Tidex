import Foundation

/// Factory for shared URLSession instances with different timeout configurations.
/// Consolidates URLSession creation to avoid multiple connection pools, which:
/// - Reduces resource usage and memory consumption
/// - Provides consistent timeout handling across the app
/// - Allows URLSession to optimize connection reuse
enum URLSessionFactory {
  /// Long-running session for heavy operations (60s request, 120s resource timeout)
  /// Use for: DataSettingsViewModel (export/import), large data transfers
  static let longRunning: URLSession = {
    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 60
    config.timeoutIntervalForResource = 120
    return URLSession(configuration: config)
  }()
}
