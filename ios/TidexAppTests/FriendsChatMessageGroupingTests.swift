import XCTest

@testable import Tidex

final class FriendsChatMessageGroupingTests: XCTestCase {
  func testDeletingTheNewestMessageIsNotANewMessage() {
    let change = FriendsThreadMessageListChangeResolver.resolve(
      oldMessageIDs: ["a", "b", "c"], newMessageIDs: ["a", "b"],
      lastMessageSenderId: "friend-1", viewerUserId: "viewer")

    XCTAssertEqual(change, .none)
  }

  func testUnreadCountAddsEveryNewMessage() {
    let outcome = FriendsThreadIncomingAppendResolver.resolve(
      previousMessageCount: 4, unreadIncomingCount: 1, newIncomingCount: 3,
      isIncoming: true, isPinnedToBottom: false)

    XCTAssertEqual(outcome.unreadIncomingCount, 4)
  }

  func testShouldNotGroupMessagesOutsideGroupingWindow() {
    let first = makeMessage(
      id: "message-1",
      senderUserId: "friend-1",
      timestamp: 1_700_000_000
    )
    let second = makeMessage(
      id: "message-2",
      senderUserId: "friend-1",
      timestamp: 1_700_000_301
    )

    XCTAssertFalse(FriendsChatMessageGrouping.shouldGroup(first, second))
  }

  func testContextUsesLeadingAndTrailingPositionsForIncomingMessageGroup() {
    let first = makeMessage(
      id: "message-1",
      senderUserId: "friend-1",
      timestamp: 1_700_000_000
    )
    let second = makeMessage(
      id: "message-2",
      senderUserId: "friend-1",
      timestamp: 1_700_000_120
    )

    let leadingContext = FriendsChatMessageGrouping.context(
      for: first,
      previous: nil,
      next: second,
      viewerUserId: "viewer-1"
    )
    let trailingContext = FriendsChatMessageGrouping.context(
      for: second,
      previous: first,
      next: nil,
      viewerUserId: "viewer-1"
    )

    XCTAssertEqual(leadingContext.position, .leading)
    XCTAssertTrue(leadingContext.showsAvatar)
    XCTAssertTrue(leadingContext.showsSenderLabel)
    XCTAssertEqual(trailingContext.position, .trailing)
    XCTAssertFalse(trailingContext.showsAvatar)
    XCTAssertFalse(trailingContext.showsSenderLabel)
  }

  private func makeMessage(
    id: String,
    senderUserId: String,
    timestamp: TimeInterval,
    body: String? = "Hello",
    metadataData: Data? = nil,
    replyToMessageId: String? = nil,
    attachments: [FriendMessageAttachment] = []
  ) -> FriendMessage {
    FriendMessage(
      id: id,
      threadId: "thread-1",
      senderUserId: senderUserId,
      messageType: .user,
      body: body,
      clientId: "client-\(id)",
      replyToMessageId: replyToMessageId,
      createdAt: Date(timeIntervalSince1970: timestamp),
      editedAt: nil,
      deletedAt: nil,
      metadataData: metadataData,
      attachments: attachments
    )
  }
}
