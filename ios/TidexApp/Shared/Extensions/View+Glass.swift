// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface file_types_order
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_magic_numbers
import SwiftUI

/// Consistent glass styling built on Liquid Glass.
enum TidexGlassShape {
  case rect(cornerRadius: CGFloat)
  case capsule
  case circle

  fileprivate var resolved: AnyShape {
    switch self {
    case .rect(let cornerRadius):
      return AnyShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))

    case .capsule:
      return AnyShape(Capsule())

    case .circle:
      return AnyShape(Circle())
    }
  }
}

extension View {
  /// Applies a Liquid Glass effect.
  func tidexGlass(
    shape: TidexGlassShape,
    tint: Color? = nil,
    clear: Bool = false,
    interactive: Bool = false
  ) -> some View {
    modifier(
      TidexGlassModifier(
        shape: shape,
        tint: tint,
        clear: clear,
        interactive: interactive
      ))
  }
}

private struct TidexGlassModifier: ViewModifier {
  let shape: TidexGlassShape
  let tint: Color?
  let clear: Bool
  let interactive: Bool

  private var glassEffect: Glass {
    var effect: Glass = clear ? .clear : .regular
    if let tint {
      effect = effect.tint(tint)
    }
    if interactive {
      effect = effect.interactive()
    }
    return effect
  }

  func body(content: Content) -> some View {
    content.glassEffect(glassEffect, in: shape.resolved)
  }
}
