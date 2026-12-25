import Foundation
import Observation
import os.log

private enum FeedbackSettingsConstants {
  static let logger: Logger = Logger(
    subsystem: "com.tidex.app",
    category: "FeedbackSettingsViewModel"
  )

  static let maxFeedbackLength: Int = 2_000
}

// MARK: - Models

/// A feedback item from the database
internal struct FeedbackItem: Codable, Identifiable {
  internal enum CodingKeys: String, CodingKey {
    case createdAt = "created_at"
    case id = "id"
    case message = "message"
    case respondedAt = "responded_at"
    case respondedBy = "responded_by"
    case response = "response"
    case userEmail = "user_email"
    case userId = "user_id"
  }

  internal let id: String
  internal let userId: String
  internal let message: String
  internal let userEmail: String
  internal let createdAt: String
  internal let response: String?
  internal let respondedAt: String?
  internal let respondedBy: String?
}

// MARK: - View Model

/// ViewModel for feedback settings
@MainActor
@Observable
internal final class FeedbackSettingsViewModel {

  // MARK: - Published State

  /// The feedback message being composed
  internal var message: String = ""

  internal var isLoading: Bool = false

  internal var isSubmitting: Bool = false

  internal var errorMessage: String?

  internal var showSuccess: Bool = false
  /// Whether feedback actions are unavailable because the session was resolved offline
  internal private(set) var isOfflineUnavailable: Bool = false

  internal var feedbackHistory: [FeedbackItem] = []

  internal var expandedItemId: String?

  // MARK: - Computed Properties

  /// Counted as the server does, where an emoji can take several.
  internal var characterCount: Int {
    message.unicodeScalars.count
  }

  internal var isOverLimit: Bool {
    characterCount > FeedbackSettingsConstants.maxFeedbackLength
  }

  internal var canSubmit: Bool {
    !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      && !isOverLimit
      && !isSubmitting && !isOfflineUnavailable
  }

  internal var characterCountText: String {
    "\(characterCount) / \(FeedbackSettingsConstants.maxFeedbackLength)"
  }

  // MARK: - Private Properties

  private var userId: String?

  // MARK: - Public Methods

  /// Load initial data - user info and feedback history
  internal func loadData() async {
    isLoading = true
    errorMessage = nil
    isOfflineUnavailable = false

    do {
      let session: AuthSession = try await AuthSessionManager.shared.getSession()
      userId = session.normalizedUserId

      await fetchFeedbackHistory()

    } catch {
      FeedbackSettingsConstants.logger.error(
        "Failed to get user session: \(error.localizedDescription)"
      )
      if ErrorTranslations.isOffline(error),
        let offlineUserId = AuthSessionManager.shared.offlineUserIdFallback()
      {
        userId = offlineUserId
        feedbackHistory = []
        isOfflineUnavailable = true
      } else {
        errorMessage = ErrorTranslations.translate(error, fallback: .commonErrorNotAuthenticated)
      }
    }

    isLoading = false
  }

  internal func submitFeedback() async {
    guard !isOfflineUnavailable else {
      errorMessage = String(localized: .feedbackOfflineSubmitUnavailable)
      return
    }

    guard userId != nil else {
      errorMessage = String(localized: .commonErrorNotAuthenticated)
      return
    }

    let trimmedMessage: String = message.trimmingCharacters(in: .whitespacesAndNewlines)

    // The submit button is disabled for empty and over-limit text (`canSubmit`), so these
    // guards only cover callers that skip it. The character counter already shows the limit.
    guard !trimmedMessage.isEmpty,
      trimmedMessage.unicodeScalars.count <= FeedbackSettingsConstants.maxFeedbackLength
    else {
      return
    }

    isSubmitting = true
    errorMessage = nil

    do {
      try await submitFeedback(message: trimmedMessage)
      await handleSuccessfulSubmission()
    } catch {
      FeedbackSettingsConstants.logger.error(
        "Failed to submit feedback: \(error.localizedDescription)"
      )
      errorMessage =
        ErrorTranslations.isOffline(error)
        ? String(localized: .feedbackOfflineSubmitUnavailable)
        : String(localized: .feedbackErrorSendFailed)
    }

    isSubmitting = false
  }

  internal func clearError() {
    errorMessage = nil
  }

  internal func resetSuccess() {
    showSuccess = false
  }

  internal func toggleExpanded(_ itemId: String) {
    if expandedItemId == itemId {
      expandedItemId = nil
    } else {
      expandedItemId = itemId
    }
  }

  // MARK: - Private Methods

  private func submitFeedback(message: String) async throws {
    struct Args: Encodable, Sendable { let message: String }
    _ = try await ConvexAPI.app.mutation(
      "feedback:submit", Args(message: message), as: ConvexAPI.Ignored.self)
  }

  private func handleSuccessfulSubmission() async {
    FeedbackSettingsConstants.logger.info("Feedback submitted successfully")
    message = ""
    showSuccess = true
    await fetchFeedbackHistory()
  }

  /// Reloads the history without the loading state, for live updates.
  internal func refreshHistory() async {
    await fetchFeedbackHistory()
  }

  /// Fetch user's feedback history
  private func fetchFeedbackHistory() async {
    guard userId != nil else {
      return
    }

    do {
      let items: [FeedbackItem] = try await ConvexAPI.app.query("feedback:mine")

      feedbackHistory = items
      FeedbackSettingsConstants.logger.info("Fetched \(items.count) feedback items")

    } catch {
      FeedbackSettingsConstants.logger.error(
        "Failed to fetch feedback history: \(error.localizedDescription)"
      )
      // Only surface offline. The form still works and other failures keep the last list.
      if ErrorTranslations.isOffline(error) {
        errorMessage = ErrorTranslations.offlineMessage
      }
    }
  }
}

// MARK: - Date Formatting Helpers

extension FeedbackItem {
  /// Format the created_at date for display
  internal func formattedDate(locale: Locale) -> String {
    guard let date = ISO8601Timestamp.date(from: createdAt) else { return createdAt }
    return formatDate(date, locale: locale)
  }

  /// Format the responded_at date for display
  internal func formattedResponseDate(locale: Locale) -> String? {
    guard let respondedAt else { return nil }
    guard let date = ISO8601Timestamp.date(from: respondedAt) else { return respondedAt }
    return formatDate(date, locale: locale)
  }

  private func formatDate(_ date: Date, locale: Locale) -> String {
    date.formatted(
      Date.FormatStyle(date: .abbreviated, time: .omitted).locale(locale).calendar(.gregorian))
  }
}
