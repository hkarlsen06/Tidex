import Foundation
import UIKit
import UserNotifications
import os.log

private let logger = Logger(subsystem: "no.tidex.app", category: "Notifications")

/// Handles push notification permission and registration
/// Request permission after a notification-related action, never during startup.
@MainActor
final class NotificationService {
  static let shared = NotificationService()
  static let threadMessageCategoryIdentifier = "THREAD_MESSAGE"
  static let threadMessageReplyActionIdentifier = "THREAD_MESSAGE_REPLY"
  static let threadMessageMarkReadActionIdentifier = "THREAD_MESSAGE_MARK_READ"

  private let authorizationStatus: @MainActor () async -> UNAuthorizationStatus
  private let requestAuthorization: @MainActor () async throws -> Bool
  private let registerForPush: @MainActor () -> Void
  private let isAppActive: @MainActor () -> Bool
  private var permissionRequestInFlight = false

  init(
    authorizationStatus: @escaping @MainActor () async -> UNAuthorizationStatus = {
      await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    },
    requestAuthorization: @escaping @MainActor () async throws -> Bool = {
      try await UNUserNotificationCenter.current().requestAuthorization(options: [
        .alert, .badge, .sound,
      ])
    },
    registerForPush: @escaping @MainActor () -> Void = {
      UIApplication.shared.registerForRemoteNotifications()
    },
    isAppActive: @escaping @MainActor () -> Bool = {
      UIApplication.shared.applicationState == .active
    }
  ) {
    self.authorizationStatus = authorizationStatus
    self.requestAuthorization = requestAuthorization
    self.registerForPush = registerForPush
    self.isAppActive = isAppActive
  }

  /// Request notification permission and register for APNs
  /// Safe to call multiple times - will only prompt user once
  func requestPermissionAndRegister(for userId: String? = nil) async {
    guard isAppActive(), !permissionRequestInFlight else { return }
    permissionRequestInFlight = true
    defer { permissionRequestInFlight = false }

    switch await authorizationStatus() {
    case .notDetermined:
      // The save/send may have completed after the app entered the background.
      guard isAppActive() else { return }
      await requestPermission(for: userId)

    case .authorized, .provisional, .ephemeral:
      registerForRemoteNotifications()

    case .denied:
      logger.info("Permission denied by user")
      PushNotificationManager.shared.permissionDenied()

    @unknown default:
      break
    }
  }

  /// Register for APNs only when the user has already granted notification permission.
  /// Use during sign-in/startup so first-run onboarding is not interrupted by a system prompt.
  func registerIfPermissionAlreadyGranted() async {
    switch await authorizationStatus() {
    case .authorized, .provisional, .ephemeral:
      registerForRemoteNotifications()

    case .denied:
      PushNotificationManager.shared.permissionDenied()

    case .notDetermined:
      break

    @unknown default:
      break
    }
  }

  /// Request notification permission from the user
  private func requestPermission(for userId: String?) async {
    do {
      let granted = try await requestAuthorization()

      if granted {
        logger.info("Permission granted")
        registerForRemoteNotifications()
        if let userId {
          NativeWidgetStorage.updateWidgetStorage(for: userId)
        }
      } else {
        logger.info("Permission denied")
        PushNotificationManager.shared.permissionDenied()
      }
    } catch {
      logger.error("Permission request failed: \(error.localizedDescription)")
      PushNotificationManager.shared.apnsRegistrationFailed(error)
    }
  }

  /// Register with APNs to receive the device token
  /// This triggers `didRegisterForRemoteNotificationsWithDeviceToken` in AppDelegate
  private func registerForRemoteNotifications() {
    registerForPush()
  }

  func registerNotificationCategories() {
    let center = UNUserNotificationCenter.current()
    let replyTitle = String(localized: .friendsChatActionReply)
    let replyPlaceholder = String(localized: .notificationsChatActionReplyPlaceholder)
    let markReadTitle = String(localized: .notificationsChatActionMarkRead)

    let categories: Set<UNNotificationCategory> = [
      UNNotificationCategory(
        identifier: Self.threadMessageCategoryIdentifier,
        actions: [
          UNTextInputNotificationAction(
            identifier: Self.threadMessageReplyActionIdentifier,
            title: replyTitle,
            options: [],
            textInputButtonTitle: replyTitle,
            textInputPlaceholder: replyPlaceholder
          ),
          UNNotificationAction(
            identifier: Self.threadMessageMarkReadActionIdentifier,
            title: markReadTitle,
            options: []
          ),
        ],
        intentIdentifiers: [],
        options: [.customDismissAction]
      ),
      UNNotificationCategory(
        identifier: "SHIFT_REMINDER",
        actions: [],
        intentIdentifiers: [],
        options: [.customDismissAction]
      ),
      UNNotificationCategory(
        identifier: "SMART_PROMPT",
        actions: [],
        intentIdentifiers: [],
        options: [.customDismissAction]
      ),
    ]

    center.setNotificationCategories(categories)
  }

  func setApplicationBadgeCount(_ count: Int) {
    let sanitizedCount = max(0, count)

    UNUserNotificationCenter.current().setBadgeCount(sanitizedCount) { error in
      if let error {
        logger.error("Failed to update app badge count: \(error.localizedDescription)")
      }
    }
  }

  func refreshApplicationBadgeCount(viewerUserId: String?) async {
    guard let viewerUserId, !viewerUserId.isEmpty else {
      setApplicationBadgeCount(0)
      return
    }

    do {
      let snapshot = try await FriendsMessagingService.shared.fetchInboxSyncSnapshotV2(
        limit: 1,
        before: nil
      )
      setApplicationBadgeCount(snapshot.unreadDirectMessageCount)
    } catch {
      logger.error("Failed to refresh app badge count: \(error.localizedDescription)")
    }
  }

  func handleThreadMessageMarkRead(threadId: String, messageId: String) async {
    guard !threadId.isEmpty, !messageId.isEmpty else { return }

    do {
      let state = try await FriendsMessagingService.shared.markThreadRead(
        threadId: threadId,
        throughMessageId: messageId
      )
      await FriendsMessagesRepository.shared.saveThreadState(state)
      await refreshApplicationBadgeCount(viewerUserId: AppCoordinator.shared.getCurrentUserId())
      await clearDeliveredFriendChatNotifications(for: threadId)
    } catch {
      logger.error("Failed to mark notification thread as read: \(error.localizedDescription)")
    }
  }

  func handleThreadMessageReply(threadId: String, messageId: String?, body: String) async {
    let trimmedBody = body.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !threadId.isEmpty, !trimmedBody.isEmpty else { return }

    // A reply can cold-launch the app before the coordinator has loaded the user, so fall back
    // to the session stored on the device, then to a fresh lookup.
    var senderUserId =
      AppCoordinator.shared.getCurrentUserId()
      ?? AuthSessionManager.shared.localSession()?.normalizedUserId
    if senderUserId == nil {
      senderUserId = await AuthSessionManager.shared.getUserIdIfAvailable()
    }
    guard let senderUserId else {
      await scheduleQuickReplyFailedNotification(threadId: threadId, body: trimmedBody)
      return
    }

    // Send first so a failed mark-read can't drop the reply.
    do {
      try await sendQuickReply(senderUserId: senderUserId, threadId: threadId, body: trimmedBody)
    } catch {
      logger.error("Failed to send quick reply from notification: \(error.localizedDescription)")
      await scheduleQuickReplyFailedNotification(threadId: threadId, body: trimmedBody)
      return
    }

    if let messageId, !messageId.isEmpty,
      let state = try? await FriendsMessagingService.shared.markThreadRead(
        threadId: threadId,
        throughMessageId: messageId
      )
    {
      await FriendsMessagesRepository.shared.saveThreadState(state)
    }
    await refreshApplicationBadgeCount(viewerUserId: AppCoordinator.shared.getCurrentUserId())
    await clearDeliveredFriendChatNotifications(for: threadId)
  }

  private func sendQuickReply(senderUserId: String, threadId: String, body: String) async throws {
    try await SingleMessageSend.run(
      isNetworkError: FriendsMessageOutbox.isConnectivityError,
      attempt: { clientId in
        _ = try await FriendsMessagingService.shared.sendMessage(
          senderUserId: senderUserId,
          threadId: threadId,
          clientId: clientId,
          body: body,
          replyToMessageId: nil,
          attachments: [],
          metadataData: nil
        )
      })
  }

  /// Tells the user that a reply typed on another account's notification wasn't sent. It names
  /// no thread, because that thread belongs to the other account.
  func reportQuickReplyNotSent(body: String) async {
    let trimmedBody = body.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedBody.isEmpty else { return }
    await scheduleQuickReplyFailedNotification(threadId: nil, body: trimmedBody)
  }

  /// Tells the user a notification quick reply wasn't sent. The body repeats the reply
  /// so it isn't lost, and tapping opens the thread when one is given.
  private func scheduleQuickReplyFailedNotification(threadId: String?, body: String) async {
    let content = UNMutableNotificationContent()
    content.title = String(localized: .notificationsChatQuickReplyFailedTitle)
    content.body = body
    content.sound = .default
    if let threadId {
      content.userInfo = [
        "type": "thread_message",
        "thread_id": threadId,
      ]
    }

    let request = UNNotificationRequest(
      identifier: "quick-reply-failed-\(threadId ?? "other-account")-\(UUID().uuidString)",
      content: content,
      trigger: nil
    )

    do {
      try await UNUserNotificationCenter.current().add(request)
    } catch {
      logger.error(
        "Failed to schedule quick reply failure notification: \(error.localizedDescription)")
    }
  }
}

// MARK: - Delivered notifications

extension NotificationService {
  /// Remove every delivered notification at sign-out. Setting the badge to 0 leaves them in
  /// Notification Center, where the last account's chat previews would stay readable.
  func clearDeliveredNotifications() {
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
  }

  /// Remove delivered friend-chat notifications for a thread after the user opens it.
  func clearDeliveredFriendChatNotifications(for threadId: String) async {
    guard !threadId.isEmpty else { return }

    let center = UNUserNotificationCenter.current()
    let identifiers = await deliveredFriendChatNotificationIdentifiers(
      for: threadId,
      center: center
    )
    guard !identifiers.isEmpty else { return }

    center.removeDeliveredNotifications(withIdentifiers: identifiers)
    center.removePendingNotificationRequests(withIdentifiers: identifiers)
  }

  /// Remove the delivered notification of a chat message that was deleted. The server asks for
  /// this with a silent push, which iOS may delay or drop.
  func clearDeliveredFriendChatNotification(forMessageId messageId: String) async {
    guard !messageId.isEmpty else { return }

    let center = UNUserNotificationCenter.current()
    let identifiers = await center.deliveredNotifications().compactMap { notification -> String? in
      let userInfo = notification.request.content.userInfo
      guard userInfo["type"] as? String == "thread_message",
        userInfo["message_id"] as? String == messageId
      else { return nil }
      return notification.request.identifier
    }
    guard !identifiers.isEmpty else { return }

    center.removeDeliveredNotifications(withIdentifiers: identifiers)
  }

  /// Remove delivered shared-shift notifications for a friend after their calendar is opened.
  func clearDeliveredSharedShiftNotifications(for ownerId: String) async {
    guard !ownerId.isEmpty else { return }

    let center = UNUserNotificationCenter.current()
    let identifiers = await deliveredSharedShiftNotificationIdentifiers(
      for: ownerId,
      center: center
    )
    guard !identifiers.isEmpty else { return }

    center.removeDeliveredNotifications(withIdentifiers: identifiers)
    center.removePendingNotificationRequests(withIdentifiers: identifiers)
  }

  private func deliveredFriendChatNotificationIdentifiers(
    for threadId: String,
    center: UNUserNotificationCenter
  ) async -> [String] {
    let notifications = await center.deliveredNotifications()
    return notifications.compactMap { notification -> String? in
      let userInfo = notification.request.content.userInfo
      let type = userInfo["type"] as? String ?? ""
      guard
        type == "thread_message" || type == "thread_screenshot"
          || type == "thread_typing" || type == "thread_reaction"
      else {
        return nil
      }

      guard let notificationThreadId = userInfo["thread_id"] as? String,
        notificationThreadId == threadId
      else {
        return nil
      }

      return notification.request.identifier
    }
  }

  private func deliveredSharedShiftNotificationIdentifiers(
    for ownerId: String,
    center: UNUserNotificationCenter
  ) async -> [String] {
    let notifications = await center.deliveredNotifications()
    return notifications.compactMap { notification -> String? in
      let userInfo = notification.request.content.userInfo
      let type = userInfo["type"] as? String ?? ""
      guard type.hasPrefix("shared_shift_") else {
        return nil
      }

      guard let notificationOwnerId = userInfo["owner_id"] as? String,
        notificationOwnerId == ownerId
      else {
        return nil
      }

      return notification.request.identifier
    }
  }
}
