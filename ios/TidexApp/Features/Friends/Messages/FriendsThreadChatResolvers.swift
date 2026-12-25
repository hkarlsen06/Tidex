import Foundation
import SwiftUI
import UIKit

enum FriendsThreadMessageMenuAction: Hashable, Sendable {
  case reply
  case copy
  case edit
  case forward
  case delete
  case report

  func title() -> String {
    switch self {
    case .reply:
      return String(localized: .friendsChatActionReply)

    case .copy:
      return String(localized: .commonCopy)

    case .edit:
      return String(localized: .friendsChatActionEdit)

    case .forward:
      return String(localized: .friendsChatActionForward)

    case .delete:
      return String(localized: .friendsChatActionDelete)

    case .report:
      return String(localized: .friendsChatReportMessage)
    }
  }

  func icon() -> Image {
    switch self {
    case .reply:
      return Image(systemName: "arrowshape.turn.up.left")

    case .copy:
      return Image(systemName: "doc.on.doc")

    case .edit:
      return Image(systemName: "pencil")

    case .forward:
      return Image(systemName: "arrowshape.turn.up.right")

    case .delete:
      return Image(systemName: "trash")

    case .report:
      return Image(systemName: "flag")
    }
  }

  static func menuItems(for message: FriendMessage, viewerUserId: String) -> [Self] {
    let hasText = !(message.normalizedBody ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      .isEmpty
    var items: [Self] = canReply(to: message) ? [.reply] : []
    if hasText {
      items.append(.copy)
    }
    if message.senderUserId == viewerUserId {
      if hasText {
        items.append(.edit)
      }
      if message.shiftSnapshot != nil {
        items.append(.forward)
      }
      items.append(.delete)
      return items
    }
    if message.shiftSnapshot != nil {
      items.append(.forward)
    }
    items.append(.report)
    return items
  }

  /// Unsent rows have a local id that the send RPC rejects as a reply reference.
  static func canReply(to message: FriendMessage) -> Bool {
    message.messageType == .user && message.deletedAt == nil && message.sendState == .sent
  }
}

enum FriendsThreadMessageStatusResolver {
  static func readReceiptMessageId(
    messages: [FriendMessage],
    viewerUserId: String,
    counterpartLastReadMessageId: String?,
    counterpartLastReadAt: Date?
  ) -> String? {
    guard let counterpartLastReadAt else {
      return nil
    }
    guard let normalizedViewerUserId = normalizedUserId(viewerUserId) else {
      return nil
    }

    return messages.last(where: {
      isReadReceiptCandidate($0, viewerUserId: normalizedViewerUserId)
        && isMessage(
          $0,
          readThroughAt: counterpartLastReadAt,
          readThroughMessageId: counterpartLastReadMessageId
        )
    })?.id
  }

  static func latestOutgoingMessageId(messages: [FriendMessage], viewerUserId: String) -> String? {
    guard let normalizedViewerUserId = normalizedUserId(viewerUserId) else {
      return nil
    }

    return messages.last(where: {
      isReadReceiptCandidate($0, viewerUserId: normalizedViewerUserId)
    })?.id
  }

  static func status(
    for message: FriendMessage,
    viewerUserId: String,
    latestOutgoingMessageId: String?,
    readReceiptMessageId: String?
  ) -> FriendsChatMessageStatus? {
    guard message.senderUserId == viewerUserId, message.messageType == .user else {
      return nil
    }

    switch message.sendState {
    case .sending:
      return .sending

    case .failed:
      return .failed

    case .sent:
      if readReceiptMessageId == message.id {
        return .read
      }
      if latestOutgoingMessageId == message.id {
        return .delivered
      }
      return nil
    }
  }

  static func shouldShowTimestamp(
    for message: FriendMessage,
    isCurrentUser: Bool,
    groupContext: FriendsChatMessageGroupContext,
    messageStatus: FriendsChatMessageStatus?
  ) -> Bool {
    guard isCurrentUser else {
      return !groupContext.joinsNext
    }

    switch messageStatus {
    case .sending, .failed:
      return false

    case .delivered, .read:
      return true

    case .none:
      return message.sendState == .sent
    }
  }

  private static func isReadReceiptCandidate(
    _ message: FriendMessage,
    viewerUserId: String
  ) -> Bool {
    normalizedUserId(message.senderUserId) == viewerUserId
      && message.messageType == .user
      && message.deletedAt == nil
  }

  private static func isMessage(
    _ message: FriendMessage,
    readThroughAt: Date,
    readThroughMessageId: String?
  ) -> Bool {
    guard let readThroughMessageId else {
      return message.createdAt <= readThroughAt
    }

    return (message.createdAt, message.id) <= (readThroughAt, readThroughMessageId)
  }

  private static func normalizedUserId(_ userId: String) -> String? {
    let normalized = userId.trimmingCharacters(in: .whitespacesAndNewlines)
    return normalized.isEmpty ? nil : normalized
  }
}

enum FriendsChatReplySwipeDirection: Equatable {
  case left
  case right
}

enum FriendsChatReplySwipeOutcome: Equatable {
  case reset
  case trigger
}

enum FriendsChatPanGestureResolver {
  static let horizontalIntentRatio: CGFloat = 1.45
  static let navigationBackDistanceThreshold: CGFloat = 72
  static let navigationBackVelocityThreshold: CGFloat = 450

  static func hasPassedMinimumDistance(translation: CGSize, minimumDistance: CGFloat) -> Bool {
    hypot(translation.width, translation.height) >= minimumDistance
  }

  static func hasHorizontalIntent(translation: CGSize) -> Bool {
    abs(translation.width) > abs(translation.height)
  }

  static func hasHorizontalIntent(velocity: CGSize, ratio: CGFloat = horizontalIntentRatio) -> Bool
  {
    abs(velocity.width) > abs(velocity.height) * ratio
  }

  static func hasDirectionalHorizontalIntent(
    velocity: CGSize,
    direction: FriendsChatReplySwipeDirection,
    ratio: CGFloat = horizontalIntentRatio
  ) -> Bool {
    guard hasHorizontalIntent(velocity: velocity, ratio: ratio) else {
      return false
    }

    switch direction {
    case .left:
      return velocity.width < 0

    case .right:
      return velocity.width > 0
    }
  }

  static func shouldTriggerNavigationBack(translation: CGSize, velocity: CGSize) -> Bool {
    guard translation.width > 0 else {
      return false
    }
    guard abs(translation.width) > abs(translation.height) else {
      return false
    }
    return translation.width >= navigationBackDistanceThreshold
      || velocity.width >= navigationBackVelocityThreshold
  }
}

enum FriendsChatReplySwipeResolver {
  static let minimumDistance: CGFloat = 20
  static let actionThreshold: CGFloat = 0.4
  static let actionWidth: CGFloat = 80
  static let velocityThreshold: CGFloat = 300

  static func clampedOffset(
    horizontal: CGFloat,
    vertical: CGFloat,
    allowedDirection: FriendsChatReplySwipeDirection
  ) -> CGFloat? {
    guard abs(horizontal) > abs(vertical) else {
      return nil
    }

    switch allowedDirection {
    case .left:
      guard horizontal < 0 else {
        return 0
      }

    case .right:
      guard horizontal > 0 else {
        return 0
      }
    }

    if abs(horizontal) > actionWidth {
      let excess = abs(horizontal) - actionWidth
      let sign: CGFloat = horizontal > 0 ? 1 : -1
      return sign * (actionWidth + excess * 0.3)
    }

    return horizontal
  }

  static func crossedThreshold(offset: CGFloat) -> Bool {
    abs(offset) >= actionWidth * actionThreshold
  }

  static func outcome(
    offset: CGFloat,
    velocity: CGFloat,
    allowedDirection: FriendsChatReplySwipeDirection
  ) -> FriendsChatReplySwipeOutcome {
    switch allowedDirection {
    case .left:
      return offset < 0 && (crossedThreshold(offset: offset) || velocity < -velocityThreshold)
        ? .trigger
        : .reset

    case .right:
      return offset > 0 && (crossedThreshold(offset: offset) || velocity > velocityThreshold)
        ? .trigger
        : .reset
    }
  }
}

enum FriendsChatTimestampRevealResolver {
  enum Surface: Equatable {
    case leadingSpacer
    case trailingSpacer
  }

  static let revealWidth: CGFloat = 64
  static let minimumDistance: CGFloat = 16

  static func activeSurface(isCurrentUser: Bool) -> Surface {
    isCurrentUser ? .leadingSpacer : .trailingSpacer
  }

  static func contentMaxWidth(baseWidth: CGFloat, isCurrentUser: Bool) -> CGFloat {
    isCurrentUser ? baseWidth : max(0, baseWidth - revealWidth)
  }

  static func clampedRevealOffset(horizontal: CGFloat, vertical: CGFloat) -> CGFloat? {
    guard abs(horizontal) > abs(vertical) else {
      return nil
    }
    guard horizontal < 0 else {
      return 0
    }
    return min(abs(horizontal), revealWidth)
  }
}

enum FriendsThreadMessageListChangeResolver {
  enum Change: Equatable {
    case none
    case prependedHistory
    case appendedIncoming
    case appendedOutgoing
  }

  static func resolve(
    oldMessageIDs: [String],
    newMessageIDs: [String],
    lastMessageSenderId: String?,
    viewerUserId: String
  ) -> Change {
    guard !newMessageIDs.isEmpty, newMessageIDs != oldMessageIDs else {
      return .none
    }

    let prependedMessage = isPrependedMessage(
      oldMessageIDs: oldMessageIDs, newMessageIDs: newMessageIDs)
    let appendedMessage = isAppendedMessage(
      oldMessageIDs: oldMessageIDs, newMessageIDs: newMessageIDs)

    guard appendedMessage, !prependedMessage else {
      return prependedMessage ? .prependedHistory : .none
    }

    return lastMessageSenderId == viewerUserId ? .appendedOutgoing : .appendedIncoming
  }

  static func isPrependedMessage(oldMessageIDs: [String], newMessageIDs: [String]) -> Bool {
    newMessageIDs.count > oldMessageIDs.count
      && newMessageIDs.first != oldMessageIDs.first
      && newMessageIDs.last == oldMessageIDs.last
  }

  static func isAppendedMessage(oldMessageIDs: [String], newMessageIDs: [String]) -> Bool {
    // After the newest message is deleted, the last one is an older message, not a new one.
    guard let last = newMessageIDs.last else { return false }
    return !oldMessageIDs.contains(last)
  }
}

struct FriendsThreadIncomingAppendOutcome: Equatable {
  let unreadIncomingCount: Int
  let showsNewMessagesPill: Bool
  let shouldPlayFeedback: Bool
}

enum FriendsThreadIncomingAppendResolver {
  static func resolve(
    previousMessageCount: Int,
    unreadIncomingCount: Int,
    newIncomingCount: Int,
    isIncoming: Bool,
    isPinnedToBottom: Bool
  ) -> FriendsThreadIncomingAppendOutcome {
    guard previousMessageCount > 0 else {
      return FriendsThreadIncomingAppendOutcome(
        unreadIncomingCount: 0,
        showsNewMessagesPill: false,
        shouldPlayFeedback: false
      )
    }

    guard !isPinnedToBottom else {
      return FriendsThreadIncomingAppendOutcome(
        unreadIncomingCount: 0,
        showsNewMessagesPill: false,
        shouldPlayFeedback: false
      )
    }

    guard isIncoming else {
      return FriendsThreadIncomingAppendOutcome(
        unreadIncomingCount: unreadIncomingCount,
        showsNewMessagesPill: unreadIncomingCount > 0,
        shouldPlayFeedback: false
      )
    }

    return FriendsThreadIncomingAppendOutcome(
      unreadIncomingCount: unreadIncomingCount + newIncomingCount,
      showsNewMessagesPill: true,
      shouldPlayFeedback: true
    )
  }
}

enum FriendsThreadOutgoingAppendScrollResolver {
  static func scrollTarget(
    change: FriendsThreadMessageListChangeResolver.Change,
    shouldScrollToNextOutgoingMessage: Bool,
    newMessageIDs: [String]
  ) -> String? {
    guard shouldScrollToNextOutgoingMessage, change == .appendedOutgoing else {
      return nil
    }

    return newMessageIDs.last
  }
}

enum FriendsThreadLiveEdgeResolver {
  static func shouldStickToLatest(
    isPinnedToBottom: Bool
  ) -> Bool {
    isPinnedToBottom
  }
}

enum FriendsThreadImageGalleryResolver {
  static func imageAttachments(messages: [FriendMessage]) -> [FriendMessageAttachment] {
    messages.flatMap { message in
      message.attachments
        .filter { $0.kind == .image }
        .sorted { lhs, rhs in
          lhs.attachmentIndex < rhs.attachmentIndex
        }
    }
  }

  static func initialSelectionID(
    requestedAttachmentID: String,
    attachments: [FriendMessageAttachment]
  ) -> String? {
    if attachments.contains(where: { $0.id == requestedAttachmentID }) {
      return requestedAttachmentID
    }

    return attachments.first?.id
  }
}

enum FriendsThreadCounterpartPreviewNavigationResolver {
  static func deepLink(for preview: SharerShiftPreview) -> AppCoordinator.DeepLink? {
    guard let shift = preview.shift else {
      return nil
    }

    return .sharing(
      sharerId: preview.sharerId,
      highlightDates: [shift.shift_date],
      changes: [
        AppCoordinator.ShiftChange(
          shiftId: shift.id,
          date: shift.shift_date,
          op: "updated"
        )
      ]
    )
  }
}

enum FriendsThreadShiftSnapshotNavigationResolver {
  static func deepLink(
    for snapshot: FriendShiftSnapshot,
    viewerUserId: String,
    cachedFriends: SharedShiftsRepository.CachedFriendsSnapshot
  ) -> AppCoordinator.DeepLink? {
    let shiftDate = snapshot.shiftDate.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !shiftDate.isEmpty else {
      return nil
    }

    if snapshot.ownerUserId == viewerUserId {
      return .shifts(dates: [shiftDate], shiftIds: nil, action: .highlight)
    }

    guard canViewSharedShifts(ownerUserId: snapshot.ownerUserId, cachedFriends: cachedFriends)
    else {
      return nil
    }

    return .sharing(
      sharerId: snapshot.ownerUserId,
      highlightDates: [shiftDate],
      changes: nil
    )
  }

  private static func canViewSharedShifts(
    ownerUserId: String,
    cachedFriends: SharedShiftsRepository.CachedFriendsSnapshot
  ) -> Bool {
    guard let sharer = cachedFriends.sharers.first(where: { $0.id == ownerUserId }) else {
      return false
    }

    let isVisible = !cachedFriends.chatOnlyUserIds.contains(ownerUserId)
    _ = sharer
    return isVisible
  }
}
