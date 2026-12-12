import SwiftUI

/// Keep both fields mounted across width changes so the keyboard and cursor stay put.
struct TimeInputsLayout: Layout {
  let fieldWidth: CGFloat

  private var pairWidth: CGFloat { fieldWidth * 2 + Spacing.sm }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let requestedWidth = proposal.width ?? pairWidth
    let width = requestedWidth.isFinite ? requestedWidth : pairWidth
    let inline = width >= pairWidth
    let field = ProposedViewSize(width: inline ? fieldWidth : width, height: nil)
    let heights = subviews.map { $0.sizeThatFits(field).height }
    let height = inline ? (heights.max() ?? 0) : heights.reduce(0, +) + Spacing.sm
    return CGSize(width: width, height: height)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    let inline = bounds.width >= pairWidth
    let field = ProposedViewSize(width: inline ? fieldWidth : bounds.width, height: nil)
    var origin = CGPoint(x: inline ? bounds.midX - pairWidth / 2 : bounds.minX, y: bounds.minY)
    for subview in subviews {
      subview.place(at: origin, proposal: field)
      if inline {
        origin.x += fieldWidth + Spacing.sm
      } else {
        origin.y += subview.sizeThatFits(field).height + Spacing.sm
      }
    }
  }
}
