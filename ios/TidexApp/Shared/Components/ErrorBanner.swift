// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable accessibility_label_for_image closure_body_length explicit_acl explicit_top_level_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_types_order implicit_optional_initialization no_empty_block no_magic_numbers
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable shorthand_optional_binding vertical_whitespace_between_cases
import SwiftUI

/// Error banner for displaying error messages
/// Appears at the top of forms when there's an error
/// Supports optional retry and dismiss actions
struct ErrorBanner: View {
  let message: String
  var onRetry: (() -> Void)?
  var onDismiss: (() -> Void)?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.xs) {
      Image(systemName: "exclamationmark.circle.fill")
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexError)
        .accessibilityHidden(true)

      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(message)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextPrimary)
          .fixedSize(horizontal: false, vertical: true)

        if let onRetry {
          Button(action: onRetry) {
            Label(.commonRetry, systemImage: "arrow.clockwise")
              .font(.tidexLabel)
          }
          .buttonStyle(.bordered)
          .controlSize(.large)
          .buttonBorderShape(.capsule)
          .tint(.tidexError)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if let onDismiss { BannerDismissButton(action: onDismiss) }
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.sm)
    .background(
      Color.tidexError.opacity(0.12),
      in: RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
    )
    .announcesToVoiceOver(message)
  }
}

/// Success banner for displaying success messages
struct SuccessBanner: View {
  enum Style {
    case inline
    case toast
  }

  let message: String
  var style: Style = .inline
  var actionTitle: LocalizedStringResource?
  var onAction: (() -> Void)?
  var onDismiss: (() -> Void)?

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  private var isToast: Bool { style == .toast }

  private var messageLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
  }

  var body: some View {
    Group {
      if isToast {
        bannerContent.tidexToastSurface()
      } else {
        bannerContent
          .background(
            Color.tidexSuccess.opacity(0.12),
            in: RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
          )
      }
    }
    .announcesToVoiceOver(message)
  }

  private var bannerContent: some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.xs) {
      Image(systemName: "checkmark.circle.fill")
        .foregroundStyle(Color.tidexSuccess)
        .font(.tidexSubheadline)
        .accessibilityHidden(true)

      messageLayout {
        Text(message)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextPrimary)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
        if let actionTitle, let onAction {
          Button(action: onAction) {
            Text(actionTitle)
              .font(.tidexLabelStrong)
              .foregroundStyle(Color.tidexBlueText)
              .fixedSize(horizontal: false, vertical: true)
              .frame(minWidth: 44, minHeight: 44)
              .contentShape(Rectangle())
          }
          .buttonStyle(TidexPressStyle())
        }
      }

      if let onDismiss { BannerDismissButton(action: onDismiss) }
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.sm)
  }
}

private struct BannerDismissButton: View {
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "xmark")
        .font(.tidexCaptionStrong)
        .foregroundStyle(Color.tidexTextMuted)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.commonDismiss))
    .padding(-Spacing.sm)
  }
}

private struct ToastSurface: ViewModifier {
  @Environment(\.colorScheme) private var colorScheme

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: CornerRadius.card, style: .continuous)
    content.background {
      shape
        .fill(Color.tidexSurfacePrimary)
        .overlay { shape.strokeBorder(Color.tidexSeparator, lineWidth: 1) }
        .shadow(color: .black.opacity(colorScheme == .dark ? 0.30 : 0.10), radius: 8, y: 2)
    }
  }
}

extension View {
  func tidexToastSurface() -> some View {
    modifier(ToastSurface())
  }

  /// Reads `message` aloud with VoiceOver when the view appears and whenever the text changes.
  func announcesToVoiceOver(_ message: String) -> some View {
    onAppear { AccessibilityNotification.Announcement(message).post() }
      .onChange(of: message) { _, newMessage in
        AccessibilityNotification.Announcement(newMessage).post()
      }
  }
}

#Preview {
  VStack(spacing: Spacing.md) {
    ErrorBanner(
      message: "Invalid email or password. Please try again.",
      onRetry: {},
      onDismiss: {}
    )

    ErrorBanner(
      message: "Connection failed. Check your network.",
      onRetry: {}
    )

    ErrorBanner(
      message: "Simple error without actions."
    )

    SuccessBanner(
      message: "A verification code has been sent to your phone.",
      onDismiss: {}
    )
  }
  .padding()
  .background(Color.tidexBackground)
}
