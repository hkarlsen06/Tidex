import SwiftUI

/// Measures the menu's parts in one pass and places them with `FriendsChatMenuPlacement`.
/// Closed, the whole stack shifts so the row sits on `closedRowFrame`, which is where it
/// grows from and goes back to.
struct FriendsChatMenuLayout: Layout {
  enum Part { case reactions, row, time, actions }

  struct PartKey: LayoutValueKey {
    static let defaultValue = Part.row
  }

  var container: CGSize
  var safeArea: EdgeInsets
  /// The row's frame in the window when the menu opened.
  var rowFrame: CGRect
  /// Where the row sits while closed, in the window. Nil keeps it in place.
  var closedRowFrame: CGRect?
  /// The content's origin in the window, which moves when the menu scrolls.
  var contentOrigin: CGPoint
  var side: FriendsChatMenuContent.Side
  var bubbleInset: CGFloat
  var isOpen: Bool
  var showsBelow: Bool

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    CGSize(width: container.width, height: placement(subviews).contentHeight)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    let placement = placement(subviews)
    var shift = CGSize.zero
    if !isOpen, let closedRowFrame {
      shift.width = closedRowFrame.minX - contentOrigin.x - placement.row.minX
      shift.height = closedRowFrame.minY - contentOrigin.y - placement.row.minY
    }
    for subview in subviews {
      let frame =
        switch subview[PartKey.self] {
        case .reactions: placement.reactions
        case .row: placement.row
        case .time: placement.time
        case .actions: placement.actions
        }
      subview.place(
        at: CGPoint(
          x: bounds.minX + frame.minX + shift.width, y: bounds.minY + frame.minY + shift.height),
        proposal: ProposedViewSize(frame.size)
      )
    }
  }

  private func placement(_ subviews: Subviews) -> FriendsChatMenuPlacement {
    func size(of part: Part, width: CGFloat? = nil) -> CGSize {
      let subview = subviews.first { $0[PartKey.self] == part }
      return subview?.sizeThatFits(ProposedViewSize(width: width, height: nil)) ?? .zero
    }
    let usableWidth =
      container.width - safeArea.leading - safeArea.trailing - 2 * FriendsChatMenuPlacement.margin
    return .place(
      .init(
        container: container,
        safeArea: safeArea,
        row: rowFrame,
        side: side,
        bubbleInset: bubbleInset,
        reactions: size(of: .reactions, width: usableWidth),
        time: size(of: .time, width: usableWidth),
        actions: size(of: .actions, width: usableWidth),
        showsBelow: showsBelow
      ))
  }
}

extension View {
  func friendsChatMenuPart(_ part: FriendsChatMenuLayout.Part) -> some View {
    layoutValue(key: FriendsChatMenuLayout.PartKey.self, value: part)
  }
}
