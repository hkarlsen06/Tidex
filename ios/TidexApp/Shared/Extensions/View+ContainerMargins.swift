import SwiftUI

extension View {
  /// The screen's page margin on `edges`: the system container margin from iOS 27.1,
  /// and the 16pt iPhone margin on iOS 26, which has no container margin.
  @ViewBuilder
  func tidexContainerMargins(_ edges: Edge.Set = .horizontal) -> some View {
    if #available(iOS 27.1, *) {
      contentMargins(for: .container, edges: edges)
    } else {
      padding(edges, Spacing.md)
    }
  }
}
