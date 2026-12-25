import SwiftUI

/// Toggle between Add tab modes.
/// Toolbar toggle with independent glass buttons
struct ShiftModeToggle: View {
  private static let toolbarHorizontalPadding: CGFloat = 10
  private static let toolbarVerticalPadding: CGFloat = 6
  private static let toolbarOuterPadding: CGFloat = 2

  @Binding var mode: AddShiftMode
  var axis: Axis = .horizontal
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .footnote) private var toolbarIconFontSize: CGFloat = 14
  private let buttonSpacing: CGFloat = 8

  var body: some View {
    let layout =
      axis == .vertical
      ? AnyLayout(VStackLayout(spacing: buttonSpacing))
      : AnyLayout(HStackLayout(spacing: buttonSpacing))
    layout {
      ForEach(AddShiftMode.displayOrder) { modeOption in
        modeButton(for: modeOption)
      }
    }
    .padding(Self.toolbarOuterPadding)
    .sensoryFeedback(.impact(weight: .light), trigger: mode)
  }

  private func modeButton(for modeOption: AddShiftMode) -> some View {
    let isSelected: Bool = mode == modeOption

    return Button {
      select(modeOption)
    } label: {
      label(for: modeOption, isSelected: isSelected)
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(localizedTitle(for: modeOption))
    .accessibilityAddTraits(isSelected ? .isSelected : [])
    .accessibilityIdentifier("add-shift.mode.\(modeOption.rawValue)")
  }

  private func label(for modeOption: AddShiftMode, isSelected: Bool) -> some View {
    // The toolbar has no room for the name at accessibility sizes, so a capsule marks the
    // selected mode there instead.
    let showsName =
      isSelected && axis == .horizontal && !dynamicTypeSize.isAccessibilitySize

    // Show the selected mode's name next to its icon.
    return HStack(spacing: Spacing.xxs) {
      Image(systemName: iconName(for: modeOption))
      if showsName {
        Text(localizedTitle(for: modeOption))
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .frame(maxWidth: 120)
      }
    }
    .font(.system(size: min(toolbarIconFontSize, Spacing.iconSize), weight: .semibold))
    .foregroundStyle(isSelected ? Color.tidexBlueText : .tidexTextSecondary)
    .padding(.horizontal, Self.toolbarHorizontalPadding)
    .padding(.vertical, Self.toolbarVerticalPadding)
    .frame(minWidth: 44, minHeight: 44)
    .background {
      if isSelected, !showsName {
        Capsule().fill(Color.tidexBlue.opacity(0.15))
      }
    }
    .contentShape(Capsule())
  }

  private func iconName(for mode: AddShiftMode) -> String {
    switch mode {
    case .single:
      return "1.calendar"

    case .recurring:
      return "repeat"

    case .events:
      return "calendar.and.person"
    }
  }

  private func localizedTitle(for mode: AddShiftMode) -> String {
    switch mode {
    case .single:
      return String(localized: .addShiftModeSingle)

    case .recurring:
      return String(localized: .addShiftModeRecurring)

    case .events:
      return String(localized: .addShiftModeEvents)
    }
  }

  private func select(_ modeOption: AddShiftMode) {
    guard mode != modeOption else { return }
    if reduceMotion {
      mode = modeOption
    } else {
      withAnimation(.spring(response: 0.25, dampingFraction: 0.85)) {
        mode = modeOption
      }
    }
  }
}

// MARK: - Preview

#Preview {
  VStack(spacing: Spacing.mlg) {
    ShiftModeToggle(mode: .constant(.single))
    ShiftModeToggle(mode: .constant(.recurring))
    ShiftModeToggle(mode: .constant(.events))
  }
  .padding()
  .background(Color.tidexBackground)
}

@available(iOS 27.1, *)
struct AdaptiveShiftModeToolbarControl: View {
  @Environment(\.toolbarVerticalEdge) private var verticalEdge
  @Binding var mode: AddShiftMode

  var body: some View {
    ShiftModeToggle(mode: $mode, axis: verticalEdge == nil ? .horizontal : .vertical)
      .fixedSize()
  }
}
