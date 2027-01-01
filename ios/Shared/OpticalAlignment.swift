import SwiftUI

/// Lines up text with a rounded container below it. The container's corners curve away from its
/// edge, so text at that edge looks too far out. The offset is the corner radius divided by π.
/// DESIGN.md says when to move the label and when to move the container.
extension View {
  /// Moves a label in, for a screen where no other text shares the container's edge.
  func labelInset(_ cornerRadius: CGFloat) -> some View {
    padding(.horizontal, cornerRadius / .pi)
  }

  /// Moves a container out on both sides, for a screen where a title or body text shares the
  /// label's edge.
  func containerOutset(_ cornerRadius: CGFloat) -> some View {
    padding(.horizontal, -cornerRadius / .pi)
  }
}
