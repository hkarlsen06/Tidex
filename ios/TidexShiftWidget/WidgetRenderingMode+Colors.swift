import SwiftUI
import WidgetKit

/// The palette for each rendering mode. Tinted and clear widgets use the system's own styles.
extension WidgetRenderingMode {
  internal var background: Color {
    switch self {
    case .accented: .clear
    case .vibrant: .black.opacity(0.4)
    default: SharedPalette.background
    }
  }

  internal var primaryText: Color {
    self == .accented || self == .vibrant ? .primary : SharedPalette.textPrimary
  }

  internal var secondaryText: Color {
    self == .accented || self == .vibrant ? .secondary : SharedPalette.textSecondary
  }

  internal var mutedText: Color {
    self == .accented || self == .vibrant ? .secondary : SharedPalette.textMuted
  }

  /// Text that takes the user's tint through `widgetAccentable`.
  internal var accent: Color {
    self == .accented ? .primary : SharedPalette.blueText
  }
}
