import SwiftUI

struct FriendProfileHeader: View {
  let sharedUser: SharedUser
  let onDismiss: () -> Void

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Button(action: onDismiss) {
          Text(.commonDone)
            .font(.tidexHeadline)
            .foregroundStyle(Color.tidexBlueText)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(TidexPressStyle())
        .frame(maxWidth: .infinity, alignment: .trailing)

        FriendIdentityLabel(
          name: sharedUser.displayName, contactInfo: sharedUser.contactInfo,
          avatarURL: sharedUser.avatarUrl, initials: sharedUser.initials, isProfile: true
        )
      }
      .padding(.vertical, Spacing.xs)
    }
    .listRowBackground(Color.clear)
  }
}

struct FriendIdentityLabel: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  let name: String
  let contactInfo: String?
  let avatarURL: String?
  let initials: String
  var isProfile = false

  var body: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))

    layout {
      AvatarView(url: avatarURL, initials: initials, size: isProfile ? 64 : AvatarView.Size.medium)

      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(name)
          .font(isProfile ? .tidexTitle : .tidexBodyMedium)
          .foregroundStyle(Color.tidexTextPrimary)
          .accessibilityAddTraits(isProfile ? .isHeader : [])

        if let contactInfo {
          Text(contactInfo)
            .font(isProfile ? .tidexSubheadline : .tidexFootnote)
            .foregroundStyle(Color.tidexTextMuted)
        }
      }
      .fixedSize(horizontal: false, vertical: true)
    }
  }
}

struct FriendSecondaryButton: View {
  @Environment(\.isEnabled) private var isEnabled
  let title: LocalizedStringResource
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.tidexButton)
        .foregroundStyle(isEnabled ? Color.tidexBlueText : Color.tidexTextMuted)
        .tidexActionLabel()
    }
    .buttonStyle(TidexPressStyle())
  }
}
