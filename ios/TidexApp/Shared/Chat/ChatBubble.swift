import SwiftUI

/// A row on the counterpart's side of the chat.
struct ChatMessageRow<Content: View>: View {
  @ViewBuilder let content: () -> Content

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        content()
      }
      Spacer(minLength: Spacing.xxxl)
    }
    .padding(.horizontal, Spacing.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
