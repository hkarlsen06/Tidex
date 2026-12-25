import Foundation

struct FriendChatRoute: Hashable {
  let threadId: String
  let counterpartUserId: String
  let displayName: String
  let avatarUrl: String?
  let initialMessageId: String?
  let notificationTypingUserId: String?
  let navigationRequestId: UUID?

  init(
    thread: FriendThread,
    fallbackDisplayName: String,
    fallbackAvatarUrl: String?,
    initialMessageId: String? = nil,
    notificationSenderUserId: String? = nil,
    notificationTypingUserId: String? = nil,
    navigationRequestId: UUID? = nil
  ) {
    self.threadId = thread.id
    self.counterpartUserId =
      Self.nonEmptyString(thread.counterpartUserId)
      ?? Self.nonEmptyString(notificationSenderUserId)
      ?? ""
    self.displayName =
      Self.nonEmptyString(thread.counterpartDisplayName)
      ?? Self.nonEmptyString(fallbackDisplayName)
      ?? fallbackDisplayName
    self.avatarUrl =
      Self.nonEmptyString(thread.counterpartAvatarUrl)
      ?? Self.nonEmptyString(fallbackAvatarUrl)
    self.initialMessageId = Self.nonEmptyString(initialMessageId)
    self.notificationTypingUserId = Self.nonEmptyString(notificationTypingUserId)
    self.navigationRequestId =
      navigationRequestId
      ?? (self.initialMessageId != nil
        || notificationSenderUserId != nil
        || self.notificationTypingUserId != nil
        ? UUID() : nil)
  }

  private static func nonEmptyString(_ value: String?) -> String? {
    guard let value else { return nil }
    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? nil : trimmed
  }
}
