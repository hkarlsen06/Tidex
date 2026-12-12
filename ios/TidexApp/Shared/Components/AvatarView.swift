// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface no_magic_numbers
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable type_contents_order
import SwiftUI

/// Reusable avatar component with image loading and initials fallback
/// Used across Friends tab, Sharing views, and profile displays
struct AvatarView: View {
  @Environment(\.displayScale) private var displayScale

  let url: String?
  let initials: String
  let size: CGFloat

  /// Standard avatar sizes for consistency
  enum Size {
    /// Small avatar (28pt) - used in toolbars
    static let small: CGFloat = 28
    /// Medium avatar (40pt) - used in list rows
    static let medium: CGFloat = 40
    /// Large avatar (44pt) - used in cards
    static let large: CGFloat = 44
  }

  var body: some View {
    // The name always sits next to the avatar, so VoiceOver skips it instead of spelling the initials.
    avatar
      .accessibilityHidden(true)
  }

  @ViewBuilder
  private var avatar: some View {
    if let urlString = url, let imageUrl = URL(string: urlString) {
      CachedAsyncImage(
        url: imageUrl,
        syncToNotificationServiceCache: true,
        maxPixelSize: size * displayScale
      ) { image in
        image
          .resizable()
          .scaledToFill()
          .frame(width: size, height: size)
          .clipShape(Circle())
      } placeholder: {
        initialsView
      }
    } else {
      initialsView
    }
  }

  private var initialsView: some View {
    Circle()
      .fill(Color.tidexBlue.opacity(0.2))
      .frame(width: size, height: size)
      .overlay(
        Text(initials)
          .font(.system(size: fontSize, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .padding(.horizontal, Spacing.micro)
          .foregroundStyle(Color.tidexBlueText)
      )
  }

  /// Calculate appropriate font size based on avatar size
  private var fontSize: CGFloat {
    // Scale font relative to avatar size (roughly 35% of avatar size)
    max(10, size * 0.35)
  }
}

// MARK: - Preview

#Preview {
  VStack(spacing: Spacing.mlg) {
    // With image URL
    AvatarView(
      url: "https://example.com/avatar.jpg",
      initials: "JD",
      size: AvatarView.Size.large
    )

    // With initials (no URL)
    HStack(spacing: Spacing.md) {
      AvatarView(url: nil, initials: "JD", size: AvatarView.Size.small)
      AvatarView(url: nil, initials: "AB", size: AvatarView.Size.medium)
      AvatarView(url: nil, initials: "XY", size: AvatarView.Size.large)
    }

    // Various initials
    HStack(spacing: Spacing.md) {
      AvatarView(url: nil, initials: "O", size: AvatarView.Size.medium)
      AvatarView(url: nil, initials: "KH", size: AvatarView.Size.medium)
      AvatarView(url: nil, initials: "?", size: AvatarView.Size.medium)
    }
  }
  .padding()
  .background(Color.tidexBackground)
}
