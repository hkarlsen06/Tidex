import SwiftUI

/// Switch that makes a supplement add to the others it overlaps, instead of competing with them.
struct SupplementAddOnToggle: View {
  @Binding var isOn: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Toggle(isOn: $isOn) {
        Text(.supplementsAddOnTopLabel)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .tint(.tidexBlue)

      Text(.supplementsAddOnTopFootnote)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
    }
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
