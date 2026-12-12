// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable convenience_type explicit_acl explicit_top_level_acl explicit_type_interface
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_name prefer_self_in_static_references type_contents_order
import SwiftUI

// MARK: - Pull to Refresh Configuration

/// Kept for API compatibility with existing call sites.
struct PullToRefreshConfig {
  static let `default` = Self()
}

// MARK: - Pull to Refresh Container

/// A thin native `.refreshable` wrapper for non-scrollable content.
/// For already-scrollable views, apply `.refreshable` directly on the ScrollView/List instead.
struct PullToRefreshContainer<Content: View>: View {

  // MARK: - Properties

  let onRefresh: () async -> Void
  let config: PullToRefreshConfig
  let alignment: Alignment
  @ViewBuilder let content: () -> Content

  // MARK: - Initialization

  init(
    config: PullToRefreshConfig = .default,
    alignment: Alignment = .top,
    onRefresh: @escaping () async -> Void,
    @ViewBuilder content: @escaping () -> Content
  ) {
    self.config = config
    self.alignment = alignment
    self.onRefresh = onRefresh
    self.content = content
  }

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

// MARK: - View Extension

extension View {
  /// Adds pull-to-refresh functionality to non-scrollable content.
  /// For scrollable content, prefer applying `.refreshable` directly.
  func pullToRefresh(
    config: PullToRefreshConfig = .default,
    onRefresh: @escaping () async -> Void
  ) -> some View {
    PullToRefreshContainer(config: config, onRefresh: onRefresh) {
      self
    }
  }
}

// MARK: - Preview

#Preview {
  struct PreviewContainer: View {
    @State private var refreshCount = 0

    var body: some View {
      ZStack {
        Color.tidexBackground
          .ignoresSafeArea()

        VStack(spacing: Spacing.mlg) {
          Text("Pull down to refresh")
            .font(.headline)
            .foregroundStyle(Color.tidexTextPrimary)

          Text("Refreshed \(refreshCount) times")
            .font(.subheadline)
            .foregroundStyle(Color.tidexTextSecondary)
        }
      }
      .pullToRefresh {
        try? await Task.sleep(for: .milliseconds(1_500))
        refreshCount += 1
      }
    }
  }

  return PreviewContainer()
}
