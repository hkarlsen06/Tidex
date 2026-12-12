// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface file_types_order
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_empty_block no_magic_numbers
import SwiftUI

/// Primary action button with Tidex brand styling
/// Used for main CTAs like "Log in", "Sign up", etc.
struct PrimaryButton: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  let title: String
  let action: () -> Void
  var isLoading: Bool = false
  var isDisabled: Bool = false

  var body: some View {
    Button {
      Haptics.play(.medium)
      action()
    } label: {
      Text(title)
        .font(.tidexButton)
        .tidexActionLabel()
        .tidexBusyLabel(isLoading)
        .background(
          Color.tidexBrandPrimary.opacity(isDisabled && !isLoading ? 0.5 : 1), in: Capsule()
        )
        .foregroundStyle(Color.tidexTextOnBrand)
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(title)
    .accessibilityValue(isLoading ? Text(.commonLoading) : Text(verbatim: ""))
    .disabled(isDisabled || isLoading)
    .motionAnimation(.affordance, value: isLoading, reduceMotion: reduceMotion)
    .motionAnimation(.affordance, value: isDisabled, reduceMotion: reduceMotion)
  }
}

struct TidexSaveButton: View {
  let isSaving: Bool
  let canSave: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(.commonSave)
        .font(.tidexButton)
        .foregroundStyle(canSave ? Color.tidexBlueText : Color.tidexTextMuted)
        .tidexBusyLabel(isSaving, tint: .tidexBlueText)
    }
    .disabled(isSaving || !canSave)
    .accessibilityLabel(Text(.commonSave))
    .accessibilityValue(isSaving ? Text(.commonLoading) : Text(verbatim: ""))
  }
}

#Preview {
  VStack(spacing: Spacing.md) {
    PrimaryButton(title: "Log in", action: {})

    PrimaryButton(title: "Loading...", action: {}, isLoading: true)

    PrimaryButton(title: "Disabled", action: {}, isDisabled: true)
  }
  .padding()
  .background(Color.tidexBackground)
}
