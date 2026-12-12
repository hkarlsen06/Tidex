import SwiftUI

/// Keep values below their labels throughout a group at accessibility sizes.
struct TidexValueRow<Label: View, Value: View>: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ViewBuilder let label: Label
  @ViewBuilder let value: Value

  var body: some View {
    content
      .monospacedDigit()
      .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder
  private var content: some View {
    if dynamicTypeSize.isAccessibilitySize {
      stacked
    } else {
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
          label
          Spacer(minLength: Spacing.sm)
          value
        }
        stacked
      }
    }
  }

  private var stacked: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      label
      value
    }
    .fixedSize(horizontal: false, vertical: true)
  }
}
