import SwiftUI

/// Keep values together, moving them below the label when the pair won't fit on one line.
struct TidexValueRow<Label: View, Value: View>: View {
  @ViewBuilder let label: Label
  @ViewBuilder let value: Value

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .firstTextBaseline, spacing: 0) {
        label
        Spacer(minLength: Spacing.sm)
        value
      }

      VStack(alignment: .leading, spacing: Spacing.xxs) {
        label
        value
      }
      .fixedSize(horizontal: false, vertical: true)
    }
    .monospacedDigit()
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
