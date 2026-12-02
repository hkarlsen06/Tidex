import SwiftUI

/// Where the long-press menu puts the held row, the emoji above it and the time and actions
/// under it, in the window's coordinates before anything scrolls. The row stays where it was
/// unless the stack would cross the safe area, and the stack scrolls when it can't fit.
nonisolated struct FriendsChatMenuPlacement: Equatable {
  struct Input {
    /// The window's size.
    var container: CGSize
    /// The window's safe area, the keyboard included while it shows.
    var safeArea: EdgeInsets
    /// The row's frame in the window, as it sits in the chat.
    var row: CGRect
    var side: FriendsChatMenuContent.Side
    /// How far the bubble sits in from the row's edge on `side`.
    var bubbleInset: CGFloat
    /// Zero when the row takes no reaction.
    var reactions: CGSize
    var time: CGSize
    /// Zero when the row has no actions.
    var actions: CGSize
    /// False while the emoji keyboard shows, which hides the time and actions.
    var showsBelow = true
  }

  var row: CGRect
  var reactions: CGRect
  var time: CGRect
  var actions: CGRect
  /// The window's height, or more when the stack is taller than the screen and scrolls.
  var contentHeight: CGFloat

  static let margin: CGFloat = 8
  static let reactionsGap: CGFloat = 4
  static let timeGap: CGFloat = 6
  static let actionsGap: CGFloat = 10

  static func place(_ input: Input) -> Self {
    let above = input.reactions.height > 0 ? input.reactions.height + reactionsGap : 0
    let actionsHeight = input.actions.height > 0 ? actionsGap + input.actions.height : 0
    let below = input.showsBelow ? timeGap + input.time.height + actionsHeight : 0
    let top = input.safeArea.top + margin
    let bottom = input.container.height - input.safeArea.bottom - margin
    let stackHeight = above + input.row.height + below

    let rowY: CGFloat
    var contentHeight = input.container.height
    if stackHeight > bottom - top {
      rowY = top + above
      contentHeight = top + stackHeight + (input.container.height - bottom)
    } else {
      rowY = min(max(input.row.minY, top + above), bottom - below - input.row.height)
    }

    let row = CGRect(origin: CGPoint(x: input.row.minX, y: rowY), size: input.row.size)
    func aligned(_ size: CGSize, y: CGFloat) -> CGRect {
      let x =
        switch input.side {
        case .leading: row.minX + input.bubbleInset
        case .trailing: row.maxX - input.bubbleInset - size.width
        }
      let minX = input.safeArea.leading + margin
      let maxX = max(minX, input.container.width - input.safeArea.trailing - margin - size.width)
      return CGRect(origin: CGPoint(x: min(max(x, minX), maxX), y: y), size: size)
    }
    let time = aligned(input.time, y: row.maxY + timeGap)
    return Self(
      row: row,
      reactions: aligned(input.reactions, y: row.minY - above),
      time: time,
      actions: aligned(input.actions, y: time.maxY + actionsGap),
      contentHeight: contentHeight
    )
  }
}
