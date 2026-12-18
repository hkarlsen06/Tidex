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
        TidexValueRowLine(spacing: Spacing.sm) {
          HStack(alignment: .firstTextBaseline, spacing: 0) { label }
          HStack(alignment: .firstTextBaseline, spacing: 0) { value }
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

/// A label on the leading side and a value on the trailing side of one line.
///
/// A one-line label shares its baseline with the value. When the label runs to more lines, such
/// as a title with a subtitle under it, the value sits in the middle of it instead, level with
/// the chevron or badge that rows centre beside it.
struct TidexValueRowLine: Layout {
  var spacing: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
    guard subviews.count == 2 else { return .zero }
    let value = subviews[1].sizeThatFits(.unspecified)
    let proposed = proposal.width.flatMap { $0.isFinite ? $0 : nil }
    let labelWidth = proposed.map { max(0, $0 - value.width - spacing) }
    let label = subviews[0].sizeThatFits(ProposedViewSize(width: labelWidth, height: nil))
    let width = proposed ?? (label.width + spacing + value.width)
    let frames = place(width: width, subviews: subviews)
    return CGSize(width: width, height: frames.height)
  }

  func placeSubviews(
    in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()
  ) {
    guard subviews.count == 2 else { return }
    let frames = place(width: bounds.width, subviews: subviews)
    subviews[0].place(
      at: CGPoint(x: bounds.minX, y: bounds.minY + frames.labelY),
      proposal: ProposedViewSize(width: frames.labelWidth, height: nil))
    subviews[1].place(
      at: CGPoint(x: bounds.maxX - frames.valueWidth, y: bounds.minY + frames.valueY),
      proposal: .unspecified)
  }

  private struct Frames {
    let labelWidth: CGFloat
    let valueWidth: CGFloat
    let labelY: CGFloat
    let valueY: CGFloat
    let height: CGFloat
  }

  private func place(width: CGFloat, subviews: Subviews) -> Frames {
    let valueSize = subviews[1].sizeThatFits(.unspecified)
    let labelWidth = max(0, width - valueSize.width - spacing)
    let labelProposal = ProposedViewSize(width: labelWidth, height: nil)
    let label = subviews[0].dimensions(in: labelProposal)
    let value = subviews[1].dimensions(in: .unspecified)

    let labelIsOneLine =
      abs(label[VerticalAlignment.lastTextBaseline] - label[VerticalAlignment.firstTextBaseline])
      < 1
    var labelY: CGFloat
    var valueY: CGFloat
    if labelIsOneLine {
      let baseline = max(
        label[VerticalAlignment.firstTextBaseline], value[VerticalAlignment.firstTextBaseline])
      labelY = baseline - label[VerticalAlignment.firstTextBaseline]
      valueY = baseline - value[VerticalAlignment.firstTextBaseline]
    } else {
      let height = max(label.height, value.height)
      labelY = (height - label.height) / 2
      valueY = (height - value.height) / 2
    }
    let top = min(labelY, valueY)
    labelY -= top
    valueY -= top
    let height = max(labelY + label.height, valueY + value.height)
    return Frames(
      labelWidth: labelWidth, valueWidth: valueSize.width, labelY: labelY, valueY: valueY,
      height: height)
  }
}
