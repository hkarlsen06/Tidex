import SwiftUI

struct TidexPressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.tidexPressFeedback(isPressed: configuration.isPressed)
  }
}

extension View {
  func tidexPressFeedback(isPressed: Bool) -> some View {
    modifier(TidexPressFeedback(isPressed: isPressed))
  }

  func tidexEmptyStateAction() -> some View {
    buttonStyle(.borderedProminent)
      .controlSize(.large)
      .tint(.tidexBrandPrimary)
      .multilineTextAlignment(.center)
  }

  func tidexActionLabel() -> some View {
    multilineTextAlignment(.center)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
      .contentShape(Capsule())
  }

  /// Keep the button's size when its label gives way to a spinner.
  func tidexBusyLabel(_ isBusy: Bool, tint: Color = .tidexTextOnBrand) -> some View {
    opacity(isBusy ? 0 : 1)
      .overlay {
        if isBusy {
          ProgressView()
            .tint(tint)
            .accessibilityHidden(true)
        }
      }
  }

  func tidexFieldOutline(
    isFocused: Bool, hasError: Bool = false, cornerRadius: CGFloat = CornerRadius.field
  ) -> some View {
    overlay {
      TidexFieldOutline(isFocused: isFocused, hasError: hasError, cornerRadius: cornerRadius)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
  }
}

private struct TidexPressFeedback: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.isEnabled) private var isEnabled
  let isPressed: Bool

  func body(content: Content) -> some View {
    let pressed = isEnabled && isPressed
    content
      .scaleEffect(pressed && !reduceMotion ? 0.97 : 1)
      .opacity(pressed ? 0.9 : 1)
      .motionAnimation(.affordance, value: pressed, reduceMotion: reduceMotion)
      .hoverEffect(.highlight, isEnabled: isEnabled)
  }
}

private struct TidexFieldOutline: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let isFocused: Bool
  let hasError: Bool
  let cornerRadius: CGFloat

  private var tint: Color {
    if hasError { return .tidexError }
    return isFocused ? .tidexBlueText : .tidexBorder
  }

  var body: some View {
    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
      .strokeBorder(tint, lineWidth: isFocused || hasError ? 2 : 1)
      .motionAnimation(.affordance, value: isFocused, reduceMotion: reduceMotion)
      .motionAnimation(.affordance, value: hasError, reduceMotion: reduceMotion)
  }
}
