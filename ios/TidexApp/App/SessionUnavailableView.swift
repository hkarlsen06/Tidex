import SwiftUI

/// Shown while Clerk has a session but the Tidex profile can't be loaded. Retry can keep
/// failing, for a banned account or one whose deletion stalled, so Log out is the way out.
struct SessionUnavailableView: View {
  let onRetry: () async -> Void
  let onLogOut: () async -> Void

  @State private var isLoggingOut = false

  var body: some View {
    ContentUnavailableView {
      Label(
        String(localized: .authErrorSessionTimedOut),
        systemImage: "person.crop.circle.badge.exclamationmark"
      )
    } actions: {
      Button(String(localized: .commonRetry)) {
        Task { await onRetry() }
      }
      .tidexEmptyStateAction()
      .disabled(isLoggingOut)

      Button {
        isLoggingOut = true
        Task {
          await onLogOut()
          isLoggingOut = false
        }
      } label: {
        Text(.userMenuLogout)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
          .tidexBusyLabel(isLoggingOut, tint: .tidexTextSecondary)
          .frame(minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .disabled(isLoggingOut)
      .accessibilityIdentifier("session-unavailable.log-out")
    }
  }
}
