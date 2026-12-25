import SwiftUI

/// Full-screen loading overlay with smooth animations
/// Used during async operations like login
struct LoadingOverlay: View {
  var message: String?

  var body: some View {
    ZStack {
      // Light dim: enough to show the screen is busy and to block taps, without hiding what's behind.
      Color.black.opacity(0.25)
        .ignoresSafeArea()

      VStack(spacing: Spacing.sm) {
        ProgressView()
          .controlSize(.large)
          .tint(.tidexTextSecondary)
          .frame(width: 44, height: 44)

        if let message {
          Text(message)
            .font(.tidexSubheadline)
            .foregroundStyle(Color.tidexTextPrimary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
      .padding(Spacing.lg)
      .frame(minWidth: 112, maxWidth: 240)
      .background(
        Color.tidexSurfacePrimary,
        in: RoundedRectangle(cornerRadius: CornerRadius.xxl, style: .continuous)
      )
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(message.map { Text($0) } ?? Text(.commonLoading))
    }
    .accessibilityAddTraits(.isModal)
  }
}

/// View modifier for applying loading overlay with smooth transitions
struct LoadingModifier: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  let isLoading: Bool
  var message: String?

  func body(content: Content) -> some View {
    content
      .accessibilityHidden(isLoading)
      .allowsHitTesting(!isLoading)
      .overlay {
        if isLoading {
          LoadingOverlay(message: message)
            .transition(.opacity)
        }
      }
      .motionAnimation(.feedback, value: isLoading, reduceMotion: reduceMotion)
  }
}

extension View {
  /// Apply a loading overlay to the view with smooth transitions
  func loading(_ isLoading: Bool, message: String? = nil) -> some View {
    modifier(LoadingModifier(isLoading: isLoading, message: message))
  }
}

#Preview {
  ZStack {
    Color.tidexBackground.ignoresSafeArea()

    Text("Content behind overlay")
      .foregroundStyle(Color.tidexTextPrimary)
  }
  .loading(true, message: "Logging in...")
}
