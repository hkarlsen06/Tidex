import SwiftUI

struct DashboardPlaceholder: View {
  let width: CGFloat
  let height: CGFloat
  var isEmphasized = false

  var body: some View {
    RoundedRectangle(cornerRadius: min(CornerRadius.lg, height / 4), style: .continuous)
      .fill(Color.tidexTextMuted.opacity(isEmphasized ? 0.26 : 0.17))
      .frame(minWidth: 0, idealWidth: width, maxWidth: width)
      .frame(height: height)
      .accessibilityHidden(true)
  }
}

struct EmptyShiftCard: View {
  var isLoading = false
  var onAddShift: (() -> Void)?
  var isElevated = true

  var body: some View {
    Group {
      if isLoading {
        ShiftCardContentLayout {
          DashboardPlaceholder(width: 140, height: 20, isEmphasized: true)
        } leadingBottom: {
          DashboardPlaceholder(width: 100, height: 17)
        } trailingTop: {
          DashboardPlaceholder(width: 96, height: 24, isEmphasized: true)
        } trailingBottom: {
          DashboardPlaceholder(width: 84, height: 17)
        }
        .padding(.vertical, ShiftCardMetrics.verticalPadding)
        .shimmer()
      } else if let onAddShift {
        addShiftButton(action: onAddShift)
      } else {
        Text(.shiftsEmptyNoShifts)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
      }
    }
    .padding(.horizontal, isElevated ? Spacing.mlg : 0)
    .frame(maxWidth: .infinity, minHeight: ShiftCardMetrics.regularCardMinHeight)
    .tidexRowSurface(
      cornerRadius: CornerRadius.card,
      fillColor: isElevated ? .tidexSurfacePrimary : .clear
    )
  }

  private var addShiftLabel: some View {
    Label {
      Text(.dashboardAddShiftButton)
        .font(.tidexButton)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
    } icon: {
      Image(systemName: "plus")
        .font(.tidexLabelStrong)
    }
    .foregroundStyle(Color.tidexTextOnBrand)
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.sm)
    .frame(minHeight: Spacing.buttonHeight)
    .background(Color.tidexBlue, in: Capsule())
  }

  /// Fills the whole card so any tap on the placeholder adds a shift. A tap gesture instead of a
  /// Button, because a Button also fires at the end of a drag and would beat the month swipe.
  private func addShiftButton(action: @escaping () -> Void) -> some View {
    let addShift = {  // swiftlint:disable:this explicit_type_interface
      Haptics.play(.light)
      action()
    }
    return
      addShiftLabel
      .hoverEffect(.highlight)
      .frame(maxWidth: .infinity, minHeight: ShiftCardMetrics.regularCardMinHeight)
      .contentShape(Rectangle())
      .onTapGesture(perform: addShift)
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, addShift)
  }
}

#Preview {
  VStack(spacing: Spacing.md) {
    EmptyShiftCard(onAddShift: {})  // swiftlint:disable:this no_empty_block
    EmptyShiftCard(isLoading: true)
  }
  .padding(.horizontal, Spacing.lg)
  .background(Color.tidexBackground)
}
