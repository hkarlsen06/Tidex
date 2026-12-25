import Foundation
import os.log

/// Service for reporting screenshot events to the backend
/// When a user takes a screenshot while viewing another user's shifts,
/// this service notifies the shift owner via push notification
@MainActor
internal final class ScreenshotNotificationService {
  private enum Constants {
    static let cooldownMinutes: TimeInterval = 5
    static let secondsPerMinute: TimeInterval = 60
  }

  private static let logger: Logger = Logger(
    subsystem: "com.tidex.app",
    category: "ScreenshotNotificationService"
  )

  internal static let shared: ScreenshotNotificationService = ScreenshotNotificationService()

  /// Cooldown tracking to prevent notification spam
  /// Key: screenshot target, Value: last reported timestamp
  private var lastReportedTimestamps: [String: Date] = [:]

  /// Tracks in-flight requests to prevent concurrent duplicate reports
  private var inFlightRequests: Set<String> = []

  /// Minimum interval between screenshot notifications for the same sharer (5 minutes)
  private let cooldownInterval: TimeInterval =
    Constants.cooldownMinutes * Constants.secondsPerMinute

  private init() {
    // Singleton.
  }

  internal func reportScreenshot(sharerId: String) async throws {
    try await reportScreenshot(
      targetKey: "shifts:\(sharerId)",
      path: "sharing:reportScreenshot",
      params: ["sharer_id": .string(sharerId)]
    )
  }

  internal func reportChatScreenshot(threadId: String) async throws {
    try await reportScreenshot(
      targetKey: "thread:\(threadId)",
      path: "threads:reportScreenshot",
      params: ["thread_id": .string(threadId)]
    )
  }

  private func reportScreenshot(
    targetKey: String,
    path: String,
    params: [String: AnyJSON]
  ) async throws {
    guard !inFlightRequests.contains(targetKey) else {
      Self.logger.info(
        "Screenshot notification skipped - request already in flight for \(targetKey)"
      )
      return
    }

    guard !isCooldownActive(for: targetKey) else {
      return
    }

    inFlightRequests.insert(targetKey)
    defer { inFlightRequests.remove(targetKey) }

    lastReportedTimestamps[targetKey] = Date()

    try await authenticateReportingSession(targetKey: targetKey)

    Self.logger.info("Reporting screenshot notification for \(targetKey)")
    try await submitScreenshotReport(targetKey: targetKey, path: path, params: params)

    Self.logger.info("Screenshot reported successfully")
  }

  private func isCooldownActive(for targetKey: String) -> Bool {
    guard let lastReported: Date = lastReportedTimestamps[targetKey] else {
      return false
    }

    let elapsed: TimeInterval = Date().timeIntervalSince(lastReported)
    guard elapsed < cooldownInterval else {
      return false
    }

    Self.logger.info(
      "Screenshot notification skipped - cooldown active (\(Int(self.cooldownInterval - elapsed))s remaining)"
    )
    return true
  }

  private func authenticateReportingSession(targetKey: String) async throws {
    do {
      _ = try await AuthSessionManager.shared.getSession()
    } catch {
      lastReportedTimestamps.removeValue(forKey: targetKey)
      throw error
    }
  }

  private func submitScreenshotReport(
    targetKey: String,
    path: String,
    params: [String: AnyJSON]
  ) async throws {
    do {
      let _: ConvexAPI.Ignored = try await ConvexAPI.app.mutation(path, params)
    } catch {
      lastReportedTimestamps.removeValue(forKey: targetKey)
      throw error
    }
  }

  deinit {
    // Singleton.
  }
}
