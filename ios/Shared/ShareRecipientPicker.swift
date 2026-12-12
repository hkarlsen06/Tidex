// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_type_interface no_magic_numbers
import SwiftUI

#if os(iOS)

  struct ShareRecipientSelectionState: Equatable {
    var selectedRecipientID: String?

    mutating func toggleSelection(recipientID: String) {
      if selectedRecipientID == recipientID {
        selectedRecipientID = nil
      } else {
        selectedRecipientID = recipientID
      }
    }

    func selectedRecipient(in recipients: [ShareRecipient]) -> ShareRecipient? {
      recipients.first(where: { $0.id == selectedRecipientID })
    }
  }

  struct ShareRecipientPickerList: View {
    let recipients: [ShareRecipient]
    @Binding var selectionState: ShareRecipientSelectionState
    var onRecipientTap: ((ShareRecipient) -> Void)?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
      LazyVStack(spacing: 10) {
        ForEach(recipients) { recipient in
          let isSelected = selectionState.selectedRecipientID == recipient.id
          Button {
            if let onRecipientTap {
              selectionState.selectedRecipientID = recipient.id
              onRecipientTap(recipient)
            } else {
              selectionState.toggleSelection(recipientID: recipient.id)
            }
          } label: {
            ShareRecipientCard(recipient: recipient, isSelected: isSelected)
              .animation(reduceMotion ? nil : .easeInOut(duration: 0.16), value: isSelected)
          }
          .buttonStyle(.plain)
          .hoverEffect(.highlight)
          .accessibilityAddTraits(isSelected ? .isSelected : [])
        }
      }
      .padding(.bottom, 12)
    }
  }

  struct ShareRecipientCard: View {
    let recipient: ShareRecipient
    let isSelected: Bool

    var body: some View {
      HStack(spacing: 12) {
        avatarView
          .accessibilityHidden(true)

        VStack(alignment: .leading, spacing: 4) {
          Text(recipient.displayName)
            .font(.body.weight(.medium))
            .foregroundStyle(.primary)

          if let statusText = recipient.statusText {
            Text(statusText)
              .font(.footnote)
              .foregroundStyle(SharedPalette.textSecondary)
          }
        }

        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)

        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
          .font(.system(size: 24, weight: .semibold))
          .foregroundStyle(isSelected ? SharedPalette.blueText : SharedPalette.textSecondary)
          .accessibilityHidden(true)
      }
      // Name and status read as one element. The avatar is decorative and the selected
      // state comes from the button's `isSelected` trait.
      .accessibilityElement(children: .combine)
      .padding(.horizontal, 14)
      .padding(.vertical, 12)
      .background(
        RoundedRectangle(cornerRadius: 18, style: .continuous)
          .fill(SharedPalette.surfacePrimary)
      )
      .overlay(
        RoundedRectangle(cornerRadius: 18, style: .continuous)
          .strokeBorder(
            isSelected ? SharedPalette.blueText : SharedPalette.textSecondary.opacity(0.16),
            lineWidth: isSelected ? 2 : 1
          )
      )
      .contentShape(.rect(cornerRadius: 18))
    }

    @ViewBuilder
    private var avatarView: some View {
      if let avatarURL = recipient.avatarURL {
        AsyncImage(url: avatarURL) { phase in
          switch phase {
          case .success(let image):
            image
              .resizable()
              .scaledToFill()

          default:
            initialsAvatar
          }
        }
        .frame(width: 48, height: 48)
        .clipShape(Circle())
      } else {
        initialsAvatar
          .frame(width: 48, height: 48)
      }
    }

    private var initialsAvatar: some View {
      ZStack {
        Circle()
          .fill(SharedPalette.blueText.opacity(0.08))

        Text(initials(from: recipient.displayName))
          .font(.subheadline.weight(.semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.45)
          .padding(4)
          .foregroundStyle(SharedPalette.blueText)
          .accessibilityHidden(true)
      }
    }

    private func initials(from name: String) -> String {
      let components = name.split(separator: " ")
      if components.count >= 2 {
        return components[0].prefix(1).uppercased() + components[1].prefix(1).uppercased()
      }

      return String(name.prefix(2)).uppercased()
    }
  }

#endif
