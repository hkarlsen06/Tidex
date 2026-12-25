// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl implicit_optional_initialization no_magic_numbers
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable vertical_whitespace_between_cases
import SwiftUI

/// Shared badge style for shift countdown/status labels.
/// The text switches without animation. It can change every second, and animating that would redraw
/// the screen nonstop for as long as the badge is visible.
struct ShiftCountdownBadge: View {
  let text: String
  let status: ShiftPreviewStatus
  var finalCountdownSeconds: Int?

  var body: some View {
    let finalSeconds = finalCountdownSeconds.flatMap { status == .active && $0 > 0 ? $0 : nil }
    let label = finalSeconds.map { String($0) } ?? text
    Text(verbatim: label)
      .font(.tidexCaptionStrong)
      .monospacedDigit()
      .frame(minWidth: finalSeconds == nil ? nil : 40)
      .padding(.horizontal, Spacing.xs)
      .padding(.vertical, Spacing.xxs)
      .background(backgroundColor, in: .rect(cornerRadius: CornerRadius.sm))
      .foregroundStyle(textColor)
      .accessibilityAddTraits(.updatesFrequently)
  }

  private var backgroundColor: Color {
    switch status {
    case .active:
      return Color.tidexSuccess.opacity(0.08)

    case .upcoming:
      return Color.tidexBlue.opacity(0.08)

    case .past:
      return .tidexSurfaceSecondary
    }
  }

  private var textColor: Color {
    switch status {
    case .active:
      return .tidexSuccess

    case .upcoming:
      return .tidexBlueText

    case .past:
      return .tidexTextMuted
    }
  }
}
