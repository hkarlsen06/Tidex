import SwiftUI

/// The same weekday choices appear in supplement and overtime editors.
struct WeekdayButtons: View {
  let selection: Set<Int>
  let toggle: (Int) -> Void

  @ScaledMetric(relativeTo: .subheadline) private var circleSize: CGFloat = 40

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 0) { buttons }
      LazyVGrid(
        columns: [GridItem(.adaptive(minimum: max(64, circleSize)), spacing: Spacing.xs)],
        alignment: .leading, spacing: Spacing.xs
      ) { buttons }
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
