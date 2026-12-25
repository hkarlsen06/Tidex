import OSLog

extension AuthSessionManager {
  /// The owner of this device's local data. The stored session answers without the network,
  /// so screens that read local data open while the server is down.
  func localDataUserId() async throws -> String {
    if let stored = offlineUserIdFallback() { return stored }
    return try await getUserId()
  }

  /// `localDataUserId`, or nil with the failure logged.
  func localDataUserIdOrNil() async -> String? {
    do {
      return try await localDataUserId()
    } catch {
      Logger(subsystem: "com.tidex.app", category: "AuthSessionManager")
        .error("Failed to get user session: \(error.localizedDescription)")
      return nil
    }
  }
}
