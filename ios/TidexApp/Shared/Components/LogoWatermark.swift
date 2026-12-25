import SwiftUI

/// Uses the same appearance-aware mark as sign-in and exported reports.
struct LogoWatermark: View {
  var body: some View {
    Image("TidexLogo")
      .resizable()
      .scaledToFit()
      .accessibilityHidden(true)
  }
}

#Preview {
  VStack(spacing: Spacing.mlg) {
    LogoWatermark()
      .frame(width: 64, height: 64)

    LogoWatermark()
      .frame(width: 32, height: 32)
  }
  .padding()
}
