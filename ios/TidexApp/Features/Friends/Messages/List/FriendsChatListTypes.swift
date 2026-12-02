import SwiftUI
import UIKit

/// One day of the chat list, newest row first, because the list is drawn upside down so
/// the newest message sits at the bottom. The list holds the newest day first.
struct FriendsChatListSection: Equatable {
  let day: Date
  let items: [FriendsChatListItem]
}

/// A row in the list. The list reloads only when its rows or their `version`s change, so a version
/// covers everything its row draws (`FriendsThreadChatProjection`).
struct FriendsChatListItem: Hashable {
  let id: String
  let version: Int
}

/// A scroll the chat asks for. The list applies each request once, by its id, so asking
/// for the same target twice scrolls twice.
struct FriendsChatScrollRequest: Equatable {
  enum Target: Equatable {
    /// The row, centered.
    case row(String, animated: Bool)
    case newest
  }

  let id = UUID()
  let target: Target
}

/// Loading older messages as the list nears its oldest loaded row.
struct FriendsChatOlderMessages {
  let hasMore: Bool
  /// How far from the oldest row, in points, the load starts.
  let triggerDistance: CGFloat
  let load: () async -> Void
}

/// One image of a row, which the menu lifts alone and sends the reaction to.
struct FriendsChatMenuFocus: Equatable {
  let attachmentID: String
  /// The image's frame in its row's own coordinate space, `FriendsChatListHandle.rowSpace`.
  let frameInRow: CGRect
}

/// Lets the chat open the menu on a row, and keeps where each row's images sit so a long press
/// on one lifts that image. Not observed: frames change while rows lay out, which must not
/// redraw the chat.
@MainActor
final class FriendsChatListHandle {
  nonisolated static let rowSpace = "friendsChatRow"

  weak var controller: FriendsChatListController?
  private var imageFrames: [String: [String: CGRect]] = [:]

  /// Replaces the row's image frames, so an image the row no longer draws, such as a sent image's
  /// local id after the server's replaced it, is forgotten.
  func setImageFrames(_ frames: [String: CGRect], rowID: String) {
    imageFrames[rowID] = frames.isEmpty ? nil : frames
  }

  func focus(rowID: String, attachmentID: String) -> FriendsChatMenuFocus? {
    imageFrames[rowID]?[attachmentID].map {
      FriendsChatMenuFocus(attachmentID: attachmentID, frameInRow: $0)
    }
  }

  func focus(rowID: String, at pointInRow: CGPoint) -> FriendsChatMenuFocus? {
    imageFrames[rowID]?.first { $0.value.contains(pointInRow) }.map {
      FriendsChatMenuFocus(attachmentID: $0.key, frameInRow: $0.value)
    }
  }

  /// Opens the menu on the row, for `attachmentID`'s image when it is given.
  func openMenu(rowID: String, attachmentID: String? = nil) {
    controller?.openMenu(rowID: rowID, attachmentID: attachmentID)
  }
}

/// The held row, as the list hands it to the long-press menu.
@MainActor
struct FriendsChatMenuSource {
  let rowID: String
  /// The held image, when the menu is for one image of the row. Its reactions go to that image.
  let attachmentID: String?
  /// A picture of the row, or of the held image, as it is on screen, upright.
  let snapshot: UIView
  /// The picture's frame in `window`, where the menu covers.
  let frame: CGRect
  weak var window: UIWindow?
  /// The picture's frame in `window` now, or nil when it is off screen. The menu returns
  /// it there when it closes.
  let currentFrame: () -> CGRect?
}

/// What the long-press menu offers on a row.
struct FriendsChatMenuContent {
  enum Side { case leading, trailing }

  /// The side the row's bubble sits on: trailing for the person's own messages.
  let side: Side
  /// When the row was written, shown under it.
  let createdAt: Date
  let actions: [FriendsThreadMessageMenuAction]
  /// The emoji offered above the row, or nil when the row takes no reaction.
  let reactions: Reactions?

  struct Reactions {
    let emojis: [String]
    /// The person's own reactions, marked in the bar. A person can react with several emoji.
    let current: Set<String>
  }
}
