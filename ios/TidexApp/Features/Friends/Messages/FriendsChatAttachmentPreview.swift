import ImageIO
import SwiftUI
import UIKit

struct ChatShiftSnapshotCard: View {
  let snapshot: FriendShiftSnapshot
  let isCurrentUser: Bool
  var showsOwnerHeader = true
  var topInset: CGFloat = 0
  // swiftlint:disable:next explicit_acl
  var onTap: (() -> Void)?
  @State private var shouldSuppressNextTap: Bool = false

  private var ownerPrimaryTextColor: Color {
    .tidexTextMuted
  }

  @ViewBuilder
  var body: some View {
    if let onTap {
      cardContent
        .contentShape(Rectangle())
        .onLongPressGesture(
          minimumDuration: FriendsThreadMessageMenuGesture.pressDuration,
          maximumDistance: 20,
          perform: {
            shouldSuppressNextTap = true
          },
          onPressingChanged: { _ in }
        )
        .onTapGesture {
          guard !shouldSuppressNextTap else {
            shouldSuppressNextTap = false
            return
          }
          onTap()
        }
        .accessibilityAddTraits(.isButton)
    } else {
      cardContent
    }
  }

  private var cardContent: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      if showsOwnerHeader {
        ownerHeader
          .padding(.horizontal, Spacing.sm)
          .frame(maxWidth: .infinity, alignment: isCurrentUser ? .trailing : .leading)
      }

      SharedShiftRow(
        shift: snapshot.renderableShift,
        isToday: snapshot.shiftDate == todayISO(),
        showEarnings: snapshot.includesEarnings,
        currency: snapshot.currency
      )
    }
    .padding(.top, topInset)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder
  private var ownerHeader: some View {
    HStack(alignment: .center, spacing: Spacing.xs) {
      if isCurrentUser {
        Spacer(minLength: 0)
        ownerName
        ownerAvatar
      } else {
        ownerAvatar
        ownerName
        Spacer(minLength: 0)
      }
    }
  }

  private var ownerAvatar: some View {
    AvatarView(
      url: snapshot.ownerAvatarUrl,
      initials: snapshot.ownerInitials,
      size: AvatarView.Size.small
    )
  }

  private var ownerName: some View {
    Text(snapshot.ownerFirstName)
      .font(.tidexCaptionStrong)
      .foregroundStyle(ownerPrimaryTextColor)
      .lineLimit(1)
  }
}

struct FriendsChatImageView: View {
  let attachment: FriendMessageAttachment
  let isCurrentUser: Bool
  let groupContext: FriendsChatMessageGroupContext
  let canReact: Bool
  let isHighlighted: Bool
  let onOpenImageAttachment: (FriendMessageAttachment) -> Void
  let onShowReactionMenu: (String?) -> Void

  var body: some View {
    FriendsChatImageAttachmentCard(
      attachment: attachment,
      isCurrentUser: isCurrentUser,
      groupContext: groupContext,
      isHighlighted: isHighlighted,
      onTap: { onOpenImageAttachment(attachment) }
    )
    .highPriorityGesture(
      TapGesture(count: 2)
        .onEnded {
          guard canReact else { return }
          onShowReactionMenu(attachment.id)
        }
    )
    .background {
      GeometryReader { proxy in
        Color.clear.preference(
          key: FriendsChatImageFramePreferenceKey.self,
          value: [attachment.id: proxy.frame(in: .named(FriendsChatListHandle.rowSpace))]
        )
      }
    }
  }
}

/// Each image's frame in its row, by attachment id, so a long press on one lifts that image alone.
struct FriendsChatImageFramePreferenceKey: PreferenceKey {
  static let defaultValue: [String: CGRect] = [:]

  static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
    value.merge(nextValue()) { _, new in new }
  }
}

struct FriendsChatReplyPayloadFramePreferenceKey: PreferenceKey {
  static let defaultValue: [String: CGRect] = [:]

  static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
    value.merge(nextValue()) { _, new in new }
  }
}
