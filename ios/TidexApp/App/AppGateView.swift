// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface
import SwiftUI

/// Full-screen block for `AppGate`. It replaces everything else, signed in or not.
struct AppGateView: View {
  let block: AppGateBlock
  let onRetry: () async -> Void

  @Environment(\.openURL) private var openURL
  @State private var isRetrying = false

  var body: some View {
    ContentUnavailableView {
      switch block {
      case .updateRequired:
        Label(String(localized: .appGateUpdateTitle), systemImage: "arrow.down.app")
      case .maintenance:
        Label(String(localized: .appGateMaintenanceTitle), systemImage: "wrench.and.screwdriver")
      }
    } description: {
      Group {
        switch block {
        case .updateRequired:
          Text(.appGateUpdateMessage)
        case .maintenance(let message?):
          Text(verbatim: message)
        case .maintenance(nil):
          Text(.appGateMaintenanceMessage)
        }
      }
      .foregroundStyle(Color.tidexTextSecondary)
      .fixedSize(horizontal: false, vertical: true)
    } actions: {
      switch block {
      case .updateRequired:
        Button(String(localized: .appGateUpdateButton)) {
          openURL(APIConfiguration.appStoreURL)
        }
        .tidexEmptyStateAction()
      case .maintenance:
        Button {
          guard !isRetrying else { return }
          isRetrying = true
          Task {
            await onRetry()
            isRetrying = false
          }
        } label: {
          Text(.commonRetry)
            .tidexBusyLabel(isRetrying)
        }
        .accessibilityLabel(Text(.commonRetry))
        .accessibilityValue(isRetrying ? Text(.commonLoading) : Text(verbatim: ""))
        .tidexEmptyStateAction()
        .disabled(isRetrying)
      }
    }
  }
}

#Preview("Update required") {
  AppGateView(block: .updateRequired) {}  // swiftlint:disable:this no_empty_block
    .background(Color.tidexBackground)
}

#Preview("Maintenance") {
  AppGateView(block: .maintenance(message: nil)) {}  // swiftlint:disable:this no_empty_block
    .background(Color.tidexBackground)
}

#Preview("Maintenance with a message") {
  AppGateView(
    block: .maintenance(
      message:
        "We are moving Tidex to a new server tonight. Your shifts are safe, and we are back by 07:00."
    )
  ) {}  // swiftlint:disable:this no_empty_block
  .background(Color.tidexBackground)
}
