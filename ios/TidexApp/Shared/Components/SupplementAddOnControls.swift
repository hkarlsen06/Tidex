import SwiftUI

/// Switch that makes a supplement add to the others it overlaps, instead of competing with them.
struct SupplementAddOnToggle: View {
  @Binding var isOn: Bool

  /// The footnote is part of the toggle's label, so the switch sits level with both lines.
  var body: some View {
    Toggle(isOn: $isOn) {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(.supplementsAddOnTopLabel)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextPrimary)
        Text(.supplementsAddOnTopFootnote)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .tint(.tidexBlue)
    .padding(Spacing.sm)
    .background(Color.tidexSurfaceSecondary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
  }
}

/// Tag for a supplement rule that is paid on top of the supplements it overlaps.
struct SupplementOnTopTag: View {
  var body: some View {
    Text(.supplementsAddOnTopTag)
      .font(.tidexMicro)
      .foregroundStyle(Color.tidexTextSecondary)
      .padding(.horizontal, Spacing.xs)
      .padding(.vertical, 3)
      .overlay(Capsule().stroke(Color.tidexBorder, lineWidth: 1))
  }
}

#Preview {
  VStack(spacing: Spacing.md) {
    SupplementAddOnToggle(isOn: .constant(true))
    SupplementOnTopTag()
  }
  .padding()
  .background(Color.tidexBackground)
}
