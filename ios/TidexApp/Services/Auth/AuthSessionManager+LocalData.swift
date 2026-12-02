import Foundation

extension AuthSessionManager {
  /// The owner of this device's local data. The stored session answers without the network,
  /// so screens that read local data open while the server is down.
  func localDataUserId() async throws -> String {
    if let stored = offlineUserIdFallback() { return stored }
    return try await getUserId()
  }
}
