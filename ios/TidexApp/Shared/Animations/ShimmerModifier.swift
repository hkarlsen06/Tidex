// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable closure_body_length conditional_returns_on_newline explicit_acl explicit_top_level_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_type_interface no_magic_numbers
import SwiftUI

/// A modifier that applies a shimmer animation to skeleton loading states
/// Creates a subtle left-to-right gradient sweep effect
struct ShimmerModifier: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.scenePhase) private var scenePhase

  /// Duration of one complete shimmer cycle
  let duration: Double

  /// Whether shimmer is active
  let isActive: Bool

  init(duration: Double = 1.5, isActive: Bool = true) {
    self.duration = duration
    self.isActive = isActive
  }

  func body(content: Content) -> some View {
    content.overlay {
      if isActive, !reduceMotion, scenePhase == .active {
        ShimmerBand(duration: duration)
          .mask(content)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
  }
}

/// Removing the band stops the repeating animation and resets its starting position.
private struct ShimmerBand: View {
  let duration: Double
  @State private var phase: CGFloat = -0.6

  var body: some View {
    GeometryReader { geometry in
      let width = geometry.size.width.layoutLength()
      LinearGradient(
        colors: [.clear, Color.tidexTextOnBrand.opacity(0.35), .clear],
        startPoint: .leading,
        endPoint: .trailing
      )
      .frame(width: width * 0.6)
      .offset(x: phase * width)
      .blendMode(.overlay)
    }
    .onAppear {
      withAnimation(.linear(duration: duration).repeatForever(autoreverses: false)) {
        phase = 1
      }
    }
  }
}

// MARK: - View Extension

extension View {
  /// Applies a shimmer animation for loading states
  /// - Parameters:
  ///   - isActive: Whether the shimmer is active (default true)
  ///   - duration: Duration of one shimmer cycle (default 1.5s)
  func shimmer(isActive: Bool = true, duration: Double = 1.5) -> some View {
    modifier(ShimmerModifier(duration: duration, isActive: isActive))
  }
}

// MARK: - Preview

#Preview {
  VStack(spacing: Spacing.md) {
    // Skeleton card with shimmer
    VStack(spacing: Spacing.xs) {
      RoundedRectangle(cornerRadius: CornerRadius.sm)
        .fill(Color.tidexTextMuted.opacity(0.3))
        .frame(width: 200, height: 56)

      RoundedRectangle(cornerRadius: CornerRadius.xs)
        .fill(Color.tidexTextMuted.opacity(0.3))
        .frame(width: 120, height: 16)
    }
    .padding(Spacing.lg)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.card)
        .fill(Color.tidexSurfacePrimary)
    )
    .shimmer()

    // Without shimmer for comparison
    VStack(spacing: Spacing.xs) {
      RoundedRectangle(cornerRadius: CornerRadius.sm)
        .fill(Color.tidexTextMuted.opacity(0.3))
        .frame(width: 200, height: 56)

      RoundedRectangle(cornerRadius: CornerRadius.xs)
        .fill(Color.tidexTextMuted.opacity(0.3))
        .frame(width: 120, height: 16)
    }
    .padding(Spacing.lg)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.card)
        .fill(Color.tidexSurfacePrimary)
    )
  }
  .padding()
  .background(Color.tidexBackground)
}
