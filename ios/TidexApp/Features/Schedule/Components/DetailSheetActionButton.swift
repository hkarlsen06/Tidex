import SwiftUI

struct DetailSheetActionButton: View {
  enum Style {
    case primary
    case secondary

    var foregroundColor: Color {
      switch self {
      case .primary:
        return .tidexTextOnBrand

      case .secondary:
        return .tidexBlueText
      }
    }

    internal var iconForegroundColor: Color {
      switch self {
      case .secondary:
        return .tidexTextPrimary

      case .primary:
        return foregroundColor
      }
    }

    var backgroundColor: Color {
      switch self {
      case .primary:
        return .tidexBlue

      case .secondary:
        return .tidexBlue.opacity(0.08)
      }
    }

    var borderColor: Color {
      switch self {
      case .secondary:
        return .tidexBlue.opacity(0.14)

      case .primary:
        return .clear
      }
    }
  }

  let title: String
  let systemImage: String?
  let style: Style
  let action: () -> Void

  init(
    title: String,
    systemImage: String? = nil,
    style: Style,
    action: @escaping () -> Void
  ) {
    self.title = title
    self.systemImage = systemImage
    self.style = style
    self.action = action
  }

  var body: some View {
    Button(action: action) {
      HStack(spacing: Spacing.xs) {
        if let systemImage {
          Image(systemName: systemImage)
            .font(.tidexLabel)
            .foregroundStyle(style.iconForegroundColor)
            .accessibilityHidden(true)
        }

        Text(title)
          .font(.tidexButton)
          .foregroundStyle(style.foregroundColor)
      }
      .tidexActionLabel()
      .background(style.backgroundColor, in: Capsule())
      .overlay { Capsule().strokeBorder(style.borderColor, lineWidth: 1) }
    }
    .buttonStyle(TidexPressStyle())
  }
}
