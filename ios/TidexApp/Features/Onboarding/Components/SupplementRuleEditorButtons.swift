import SwiftUI

/// The same weekday choices appear in supplement and overtime editors.
struct WeekdayButtons: View {
  let selection: Set<Int>
  let toggle: (Int) -> Void

  @ScaledMetric(relativeTo: .subheadline) private var scaledCircleSize: CGFloat = 40

  private var circleSize: CGFloat { min(64, scaledCircleSize) }

  var body: some View {
    WeekdayLayout(side: max(44, circleSize + Spacing.xxs)) {
      buttons
    }
  }

  private var buttons: some View {
    ForEach(1...7, id: \.self) { day in
      let isSelected = selection.contains(day)
      Button {
        toggle(day)
      } label: {
        Text(OnboardingWeekday.initial(for: day))
          .font(isSelected ? .tidexLabelStrong : .tidexLabel)
          .lineLimit(1)
          .minimumScaleFactor(0.75)
          .foregroundStyle(isSelected ? Color.tidexTextOnBrand : Color.tidexTextSecondary)
          .frame(width: circleSize, height: circleSize)
          .background(
            isSelected ? Color.tidexBrandPrimary : Color.tidexSurfaceSecondary, in: Circle()
          )
          .overlay {
            Circle().strokeBorder(isSelected ? Color.clear : Color.tidexBorder, lineWidth: 1)
          }
          .frame(minWidth: 44, maxWidth: .infinity, minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .accessibilityLabel(Text(verbatim: OnboardingWeekday.name(for: day)))
      .accessibilityInputLabels([
        OnboardingWeekday.name(for: day), OnboardingWeekday.initial(for: day),
      ])
      .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
  }
}

/// Give the sheet the full height of the week before it calculates its scroll range.
private struct WeekdayLayout: Layout {
  let side: CGFloat

  private func columns(for width: CGFloat, count: Int) -> Int {
    let fitting = max(1, Int(min(CGFloat(count), width / side)))
    let rows = (count + fitting - 1) / fitting
    return (count + rows - 1) / rows
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard !subviews.isEmpty else { return .zero }
    let ideal = CGFloat(subviews.count) * side
    let width = (proposal.width ?? ideal).layoutLength(fallback: ideal)
    let columns = columns(for: width, count: subviews.count)
    let rows = (subviews.count + columns - 1) / columns
    let height = CGFloat(rows) * side + CGFloat(rows - 1) * Spacing.xxs
    return CGSize(width: width, height: height)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    guard !subviews.isEmpty else { return }
    let width = bounds.width.layoutLength(fallback: CGFloat(subviews.count) * side)
    let columns = columns(for: width, count: subviews.count)
    let cell = ProposedViewSize(width: width / CGFloat(columns), height: side)
    for (index, subview) in subviews.enumerated() {
      let row = index / columns
      let rowCount = min(columns, subviews.count - row * columns)
      let column = CGFloat(index % columns) + CGFloat(columns - rowCount) / 2
      let center = CGPoint(
        x: bounds.minX + (column + 0.5) * width / CGFloat(columns),
        y: bounds.minY + side / 2 + CGFloat(row) * (side + Spacing.xxs))
      subview.place(at: center, anchor: .center, proposal: cell)
    }
  }
}

struct QuickSelectButton: View {
  let title: String
  let action: () -> Void

  var body: some View {
    Button(action: {
      Haptics.play(.light)
      action()
    }) {
      Text(title)
        .font(.tidexFootnoteMedium)
        .foregroundStyle(Color.tidexBlueText)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Spacing.sm)
        .padding(.vertical, Spacing.xs)
        .background(Color.tidexBlue.opacity(0.08), in: Capsule())
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }
}

struct TypeButton: View {
  let title: String
  let subtitle: String
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      VStack(spacing: Spacing.xxs) {
        Text(title)
          .font(.tidexLabelStrong)
          .foregroundStyle(isSelected ? Color.tidexTextPrimary : Color.tidexTextSecondary)

        Text(subtitle)
          .font(.tidexCaptionRegular)
          .foregroundStyle(Color.tidexTextMuted)
      }
      .multilineTextAlignment(.center)
      .padding(Spacing.xs)
      .frame(maxWidth: .infinity, minHeight: 64)
      .background(
        isSelected ? Color.tidexBrandPrimary.opacity(0.08) : Color.tidexSurfaceSecondary,
        in: .rect(cornerRadius: CornerRadius.lg)
      )
      .tidexFieldOutline(isFocused: isSelected, cornerRadius: CornerRadius.lg)
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
  }
}
