import SwiftUI

struct OnboardingButton: View {
  let title: String
  var isEnabled: Bool = true
  let action: () -> Void
  var style: ButtonStyle = .primary

  enum ButtonStyle {
    case primary
    case secondary
  }

  var body: some View {
    switch style {
    case .primary:
      PrimaryButton(title: title, action: action, isDisabled: !isEnabled)
    case .secondary:
      Button {
        Haptics.play(.medium)
        action()
      } label: {
        Text(title)
          .font(.tidexButton)
          .foregroundStyle(isEnabled ? Color.tidexBlueText : Color.tidexTextMuted)
          .tidexActionLabel()
      }
      .buttonStyle(TidexPressStyle())
      .disabled(!isEnabled)
    }
  }
}

#Preview {
  VStack(spacing: Spacing.md) {
    OnboardingButton(title: "Create Account", action: {})

    OnboardingButton(title: "Already have an account? Log in", action: {}, style: .secondary)
  }
  .padding(.horizontal, Spacing.lg)
  .frame(maxHeight: .infinity)
  .background(Color.tidexBackground)
}

extension View {
  func setupActionBar(compact: Bool = false) -> some View {
    tidexContainerMargins()
      .adaptiveContentWidth()
      .padding(.top, Spacing.sm)
      .padding(.bottom, compact ? Spacing.xs : Spacing.lg)
      .background(Color.tidexBackground)
  }

  /// Keeps the layout unchanged when it fits and lets it scroll when large text makes it overflow.
  /// The content is at least as tall as the available space, so spacers still fill the page.
  func scrollsOnOverflow(alignment: Alignment = .center) -> some View {
    GeometryReader { proxy in
      ScrollView {
        frame(minHeight: proxy.size.height, alignment: alignment)
      }
      .scrollBounceBehavior(.basedOnSize)
      .clipped()
    }
  }
}
