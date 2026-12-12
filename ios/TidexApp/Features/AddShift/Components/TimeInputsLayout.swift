import SwiftUI

/// Keep both fields mounted across width changes so the keyboard and cursor stay put.
struct TimeInputsLayout: Layout {
  let fieldWidth: CGFloat

  private var pairWidth: CGFloat { fieldWidth * 2 + Spacing.sm }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let requestedWidth = proposal.width ?? pairWidth
    let width = requestedWidth.layoutLength(fallback: pairWidth)
    let inline = width >= pairWidth
    let field = ProposedViewSize(width: inline ? fieldWidth : width, height: nil)
    let heights = subviews.map { $0.sizeThatFits(field).height.layoutLength() }
    let height = inline ? (heights.max() ?? 0) : heights.reduce(0, +) + Spacing.sm
    return CGSize(width: width, height: height)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    let width = bounds.width.layoutLength(fallback: pairWidth)
    let inline = width >= pairWidth
    let field = ProposedViewSize(width: inline ? fieldWidth : width, height: nil)
    let inset = inline ? (width - pairWidth) / 2 : 0
    var origin = CGPoint(x: bounds.minX + inset, y: bounds.minY)
    for subview in subviews {
      subview.place(at: origin, proposal: field)
      if inline {
        origin.x += fieldWidth + Spacing.sm
      } else {
        origin.y += subview.sizeThatFits(field).height.layoutLength() + Spacing.sm
      }
    }
  }
}
