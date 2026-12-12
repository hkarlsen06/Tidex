import SwiftUI

struct AdminInlineGroup<Content: View>: View {
  var spacing = Spacing.xxs
  @ViewBuilder let content: Content

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: spacing) { content }
      VStack(alignment: .leading, spacing: spacing) { content }
    }
    .fixedSize(horizontal: false, vertical: true)
  }
}

struct AdminLoadPlaceholder: View {
  let failed: Bool
  let retry: () async -> Void
  @State private var isRetrying = false

  var body: some View {
    Group {
      if failed, !isRetrying {
        ErrorBanner(
          message: String(localized: .commonErrorLoadFailed),
          onRetry: { isRetrying = true }
        )
        .tidexContainerMargins()
      } else {
        ProgressView()
          .accessibilityLabel(Text(.commonLoading))
          .frame(maxWidth: .infinity)
          .allowsHitTesting(false)
      }
    }
    .task(id: isRetrying) {
      guard isRetrying else { return }
      await retry()
      isRetrying = false
    }
  }
}

struct AdminIdentifierRow: View {
  let title: String
  let value: String

  var body: some View {
    TidexValueRow {
      Text(title)
    } value: {
      Text(verbatim: value)
        .font(.tidexMonoCaptionRegular)
        .foregroundStyle(Color.tidexTextSecondary)
        .textSelection(.enabled)
    }
  }
}
