import SwiftUI
import UIKit

/// The emoji above the held row, the person's own reactions marked, then a button that opens
/// the emoji keyboard so any emoji can be picked.
struct FriendsChatMenuReactionBar: View {
  let reactions: FriendsChatMenuContent.Reactions
  @Binding var isSearching: Bool
  let onPick: (String) -> Void

  /// Own reactions the offered emoji leave out come first, so they can be taken back.
  private var emojis: [String] {
    reactions.current.subtracting(reactions.emojis).sorted() + reactions.emojis
  }

  var body: some View {
    // Scrolls sideways when the emoji are wider than the window, as at the largest text sizes.
    ViewThatFits(in: .horizontal) {
      buttons
      ScrollView(.horizontal) { buttons }
        .scrollIndicators(.hidden)
        .fixedSize(horizontal: false, vertical: true)
    }
    .background {
      FriendsChatEmojiField(isActive: $isSearching, onPick: onPick)
        .frame(width: 1, height: 1)
        .opacity(0)
        .accessibilityHidden(true)
    }
    .background(Color.tidexSurfacePrimary, in: Capsule(style: .continuous))
  }

  private var buttons: some View {
    HStack(spacing: 0) {
      ForEach(emojis, id: \.self) { emoji in
        let isCurrent = reactions.current.contains(emoji)
        Button {
          onPick(emoji)
        } label: {
          Text(verbatim: emoji)
            .font(.title3)
            .padding(Spacing.xxxs)
            .background(isCurrent ? Color.tidexBrandPrimary : .clear, in: Circle())
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(TidexPressStyle())
        .accessibilityLabel(
          Text(
            isCurrent
              ? .friendsAccessibilityRemoveReaction(emoji) : .friendsAccessibilityReactWith(emoji))
        )
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
      }
      moreButton
    }
    .padding(.horizontal, Spacing.xxxs)
    .padding(.vertical, Spacing.xxs)
    .fixedSize()
  }

  private var moreButton: some View {
    Button {
      isSearching = true
    } label: {
      Image(systemName: "face.smiling")
        .imageScale(.large)
        .foregroundStyle(Color.tidexTextSecondary)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.friendsChatMenuMoreEmoji))
  }
}

/// A hidden text field that opens the keyboard on its emoji page while `isActive`, and hands
/// over the first emoji typed into it. Ported from exyte/Chat's `EmojiTextField`.
private struct FriendsChatEmojiField: UIViewRepresentable {
  @Binding var isActive: Bool
  let onPick: (String) -> Void

  func makeUIView(context: Context) -> EmojiTextField {
    let field = EmojiTextField()
    field.delegate = context.coordinator
    field.addTarget(
      context.coordinator, action: #selector(Coordinator.textChanged(_:)), for: .editingChanged)
    return field
  }

  func updateUIView(_ field: EmojiTextField, context: Context) {
    context.coordinator.parent = self
    if isActive, !field.isFirstResponder {
      field.becomeFirstResponder()
    } else if !isActive, field.isFirstResponder {
      field.resignFirstResponder()
    }
  }

  func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

  final class Coordinator: NSObject, UITextFieldDelegate {
    var parent: FriendsChatEmojiField

    init(parent: FriendsChatEmojiField) {
      self.parent = parent
    }

    // The keyboard closing on its own returns the menu to its actions.
    func textFieldDidEndEditing(_ textField: UITextField) {
      if parent.isActive { parent.isActive = false }
    }

    /// The first character, when it is an emoji. A text-default symbol counts with its emoji
    /// variation selector, as ❤️ does.
    private static func emoji(_ value: String) -> String? {
      guard let first = value.trimmingCharacters(in: .whitespacesAndNewlines).first else {
        return nil
      }
      let scalars = first.unicodeScalars
      let isEmoji =
        scalars.contains { $0.properties.isEmojiPresentation }
        || (scalars.count > 1 && scalars.first?.properties.isEmoji == true)
      return isEmoji ? String(first) : nil
    }

    @objc func textChanged(_ textField: UITextField) {
      let picked = textField.text.map { String($0.suffix(1)) }
      textField.text = ""
      guard let emoji = picked.flatMap(Self.emoji) else { return }
      parent.onPick(emoji)
    }
  }

  final class EmojiTextField: UITextField {
    // Together with `textInputMode`, opens the keyboard on its emoji page (from exyte/Chat).
    override var textInputContextIdentifier: String? { "" }

    override var textInputMode: UITextInputMode? {
      guard
        let emoji = UITextInputMode.activeInputModes.first(where: { $0.primaryLanguage == "emoji" })
      else {
        return super.textInputMode
      }
      // exyte/Chat found the emoji page does not open without this.
      keyboardType = .default
      return emoji
    }
  }
}
