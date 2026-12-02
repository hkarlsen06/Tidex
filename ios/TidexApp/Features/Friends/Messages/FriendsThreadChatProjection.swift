import Foundation
import SwiftUI
import UIKit

enum FriendsThreadMessagePresentationID {
  static func make(for message: FriendMessage, viewerUserId: String) -> String {
    message.logicalRowIdentity(viewerUserId: viewerUserId)
  }
}

struct FriendsThreadMessageRowProjection {
  let message: FriendMessage
  let index: Int
  let isCurrentUser: Bool
  let groupContext: FriendsChatMessageGroupContext
  let messageStatus: FriendsChatMessageStatus?
  let shouldShowTimestamp: Bool
}

struct FriendsThreadChatProjection {
  static let typingRowID = "typing-indicator"

  struct Input: Equatable {
    let messages: [FriendMessage]
    let viewerUserId: String
    let currentUserDisplayName: String
    let counterpartDisplayName: String
    let counterpartAvatarUrl: String?
    let quotedMessagesById: [String: FriendMessage]
    let counterpartLastReadMessageId: String?
    let counterpartLastReadAt: Date?
    let showsTypingIndicator: Bool
    let typingIndicatorCreatedAt: Date
  }

  // swiftlint:disable:next explicit_acl explicit_type_interface
  static let empty = Self(
    messages: [],
    sections: [],
    presentedMessageLookup: [:],
    presentedMessageIDs: [],
    imageAttachments: [],
    rowProjectionsByPresentedMessageID: [:],
    typingIndicatorJoinsPrevious: false
  )

  let messages: [FriendMessage]
  /// Days newest first, rows newest first within a day, the typing row newest of all.
  let sections: [FriendsChatListSection]
  let presentedMessageLookup: [String: FriendMessage]
  let presentedMessageIDs: [String]
  let imageAttachments: [FriendMessageAttachment]
  let rowProjectionsByPresentedMessageID: [String: FriendsThreadMessageRowProjection]
  let typingIndicatorJoinsPrevious: Bool

  // swiftlint:disable:next explicit_acl function_body_length
  static func make(input: Input) -> Self {
    guard !input.messages.isEmpty || input.showsTypingIndicator else {
      return empty
    }

    let latestOutgoingMessageId = FriendsThreadMessageStatusResolver.latestOutgoingMessageId(
      messages: input.messages,
      viewerUserId: input.viewerUserId
    )
    let readReceiptMessageId = FriendsThreadMessageStatusResolver.readReceiptMessageId(
      messages: input.messages,
      viewerUserId: input.viewerUserId,
      counterpartLastReadMessageId: input.counterpartLastReadMessageId,
      counterpartLastReadAt: input.counterpartLastReadAt
    )
    let messagesById = Dictionary(
      input.messages.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }
    )
    .merging(input.quotedMessagesById) { current, _ in current }

    var presentedMessageLookup: [String: FriendMessage] = [:]
    var presentedMessageIDs: [String] = []
    var rowProjectionsByPresentedMessageID: [String: FriendsThreadMessageRowProjection] = [:]
    var itemsByDay: [Date: [FriendsChatListItem]] = [:]
    presentedMessageLookup.reserveCapacity(input.messages.count)
    presentedMessageIDs.reserveCapacity(input.messages.count)
    rowProjectionsByPresentedMessageID.reserveCapacity(input.messages.count)

    let calendar = Calendar.gregorianCurrent
    let lastMessageIndex = input.messages.indices.last
    for index in input.messages.indices {
      let message = input.messages[index]
      let presentedMessageID = FriendsThreadMessagePresentationID.make(
        for: message,
        viewerUserId: input.viewerUserId
      )
      let previousMessage = index > input.messages.startIndex ? input.messages[index - 1] : nil
      let nextMessage =
        index < input.messages.index(before: input.messages.endIndex)
        ? input.messages[index + 1]
        : nil
      let baseGroupContext = FriendsChatMessageGrouping.context(
        for: message,
        previous: previousMessage,
        next: nextMessage,
        viewerUserId: input.viewerUserId
      )
      let groupContext =
        shouldJoinTypingIndicator(
          message: message,
          index: index,
          lastMessageIndex: lastMessageIndex,
          viewerUserId: input.viewerUserId,
          showsTypingIndicator: input.showsTypingIndicator
        )
        ? baseGroupContext.joiningNext()
        : baseGroupContext
      let isCurrentUser = message.senderUserId == input.viewerUserId
      let messageStatus = FriendsThreadMessageStatusResolver.status(
        for: message,
        viewerUserId: input.viewerUserId,
        latestOutgoingMessageId: latestOutgoingMessageId,
        readReceiptMessageId: readReceiptMessageId
      )
      let rowProjection = FriendsThreadMessageRowProjection(
        message: message,
        index: index,
        isCurrentUser: isCurrentUser,
        groupContext: groupContext,
        messageStatus: messageStatus,
        shouldShowTimestamp: FriendsThreadMessageStatusResolver.shouldShowTimestamp(
          for: message,
          isCurrentUser: isCurrentUser,
          groupContext: groupContext,
          messageStatus: messageStatus
        )
      )

      presentedMessageIDs.append(presentedMessageID)
      presentedMessageLookup[presentedMessageID] = message
      rowProjectionsByPresentedMessageID[presentedMessageID] = rowProjection
      itemsByDay[calendar.startOfDay(for: message.createdAt), default: []].append(
        FriendsChatListItem(
          id: presentedMessageID,
          version: RowVersion(
            row: rowProjection,
            quotedMessage: message.replyToMessageId.flatMap { messagesById[$0] },
            input: input
          ).hashValue
        )
      )
    }

    let typingIndicatorJoinsPrevious =
      input.messages.last.map {
        shouldJoinTypingIndicator(
          message: $0,
          index: lastMessageIndex,
          lastMessageIndex: lastMessageIndex,
          viewerUserId: input.viewerUserId,
          showsTypingIndicator: input.showsTypingIndicator
        )
      } ?? false

    var sections = itemsByDay.keys.sorted(by: >).map { day in
      FriendsChatListSection(day: day, items: itemsByDay[day, default: []].reversed())
    }
    if input.showsTypingIndicator {
      let typingRow = FriendsChatListItem(
        id: typingRowID,
        version: [
          AnyHashable(typingIndicatorJoinsPrevious), AnyHashable(input.counterpartDisplayName),
          AnyHashable(input.counterpartAvatarUrl),
        ].hashValue
      )
      if let newest = sections.first {
        sections[0] = FriendsChatListSection(day: newest.day, items: [typingRow] + newest.items)
      } else {
        sections = [
          FriendsChatListSection(
            day: calendar.startOfDay(for: input.typingIndicatorCreatedAt), items: [typingRow])
        ]
      }
    }

    return Self(
      messages: input.messages,
      sections: sections,
      presentedMessageLookup: presentedMessageLookup,
      presentedMessageIDs: presentedMessageIDs,
      imageAttachments: FriendsThreadImageGalleryResolver.imageAttachments(
        messages: input.messages),
      rowProjectionsByPresentedMessageID: rowProjectionsByPresentedMessageID,
      typingIndicatorJoinsPrevious: typingIndicatorJoinsPrevious
    )
  }

  /// The sections with the highlighted row's version changed, so only that row redraws when the
  /// highlight comes and goes.
  func sections(highlighting presentedMessageID: String?) -> [FriendsChatListSection] {
    guard let presentedMessageID else { return sections }
    return sections.map { section in
      FriendsChatListSection(
        day: section.day,
        items: section.items.map { item in
          item.id == presentedMessageID
            ? FriendsChatListItem(id: item.id, version: [item.version, 1].hashValue) : item
        }
      )
    }
  }

  /// Everything a message row draws, so its version changes whenever its drawing does.
  private struct RowVersion: Hashable {
    let message: FriendMessage
    let quotedMessage: FriendMessage?
    let groupContext: FriendsChatMessageGroupContext
    let messageStatus: FriendsChatMessageStatus?
    let shouldShowTimestamp: Bool
    let currentUserDisplayName: String
    let counterpartDisplayName: String
    let counterpartAvatarUrl: String?

    init(row: FriendsThreadMessageRowProjection, quotedMessage: FriendMessage?, input: Input) {
      message = row.message
      self.quotedMessage = quotedMessage
      groupContext = row.groupContext
      messageStatus = row.messageStatus
      shouldShowTimestamp = row.shouldShowTimestamp
      currentUserDisplayName = input.currentUserDisplayName
      counterpartDisplayName = input.counterpartDisplayName
      counterpartAvatarUrl = input.counterpartAvatarUrl
    }
  }

  private static func shouldJoinTypingIndicator(
    message: FriendMessage,
    index: Int?,
    lastMessageIndex: Int?,
    viewerUserId: String,
    showsTypingIndicator: Bool,
    now: Date = .now
  ) -> Bool {
    guard showsTypingIndicator else {
      return false
    }
    guard message.senderUserId != viewerUserId else {
      return false
    }
    guard message.messageType == .user, message.deletedAt == nil else {
      return false
    }
    guard index == lastMessageIndex else {
      return false
    }
    return now.timeIntervalSince(message.createdAt) <= FriendsChatMessageGrouping.maximumGap
  }
}

@MainActor
final class FriendsThreadChatProjectionStore {
  private var cachedInput: FriendsThreadChatProjection.Input?
  private var cachedProjection: FriendsThreadChatProjection = .empty

  func projection(for input: FriendsThreadChatProjection.Input) -> FriendsThreadChatProjection {
    guard cachedInput != input else {
      return cachedProjection
    }
    cachedInput = input
    cachedProjection = FriendsThreadChatProjection.make(input: input)
    return cachedProjection
  }
}
