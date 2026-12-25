// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable convenience_type explicit_acl explicit_top_level_acl explicit_type_interface
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_name prefer_self_in_static_references type_contents_order
import SwiftUI

// MARK: - Pull to Refresh Container

/// A thin native `.refreshable` wrapper for non-scrollable content.
/// For already-scrollable views, apply `.refreshable` directly on the ScrollView/List instead.
struct PullToRefreshContainer<Content: View>: View {

  // MARK: - Properties

  var alignment: Alignment = .top
  let onRefresh: () async -> Void
  @ViewBuilder let content: () -> Content

  // MARK: - Body

  var body: some View {
    GeometryReader { geometry in
      ScrollView {
        content()
          .frame(maxWidth: .infinity, alignment: .top)
          // +1 ensures the host is treated as scrollable, so `.refreshable` can trigger
          // even when the visible content would otherwise exactly match viewport height.
          .frame(minHeight: geometry.size.height.layoutLength() + 1, alignment: alignment)
      }
      // Required for non-scrollable/fixed-height surfaces so pull-to-refresh can arm.
      .scrollBounceBehavior(.always, axes: .vertical)
      .refreshable {
        await onRefresh()
      }
      .scrollIndicators(.hidden)
    }
  }
}

// MARK: - Preview

#Preview {
  PullToRefreshContainer {
    try? await Task.sleep(for: .milliseconds(1_500))
  } content: {
    Text("Pull down to refresh")
  }
  .background(Color.tidexBackground)
}
