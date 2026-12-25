import SwiftUI

/// The floating pill's content while Stats shows a year. It has the month picker's layout, so the
/// pill keeps its frame when the period changes. Changing year keeps the month, so switching
/// back shows the same month of the picked year.
struct StatsYearPicker: View {
  private let monthContext: SharedMonthContext = .shared
  private let navTapTargetSize: CGFloat = 44
  private let navTextSafeInset: CGFloat = Spacing.xl

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.layoutDirection) private var layoutDirection

  private var year: Int { monthContext.displayYear }

  var body: some View {
    Text(verbatim: String(year))
      .font(.tidexBodyMedium)
      .monospacedDigit()
      .foregroundStyle(Color.tidexTextPrimary)
      .contentTransition(reduceMotion ? .identity : .numericText(value: Double(year)))
      .animation(reduceMotion ? nil : .snappy, value: year)
      .lineLimit(1)
      .minimumScaleFactor(0.4)
      .frame(maxWidth: .infinity, minHeight: navTapTargetSize)
      .padding(.horizontal, navTextSafeInset)
      .contentShape(Rectangle())
      .highPriorityGesture(
        LongPressGesture(minimumDuration: 0.35)
          .onEnded { _ in
            guard year != Date.currentYearMonth().year else { return }
            Haptics.play(.heavy)
            goToCurrentYear()
          }
      )
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(.commonYear))
      .accessibilityValue(Text(verbatim: String(year)))
      .accessibilityAddTraits(.isHeader)
      .accessibilityAdjustableAction { direction in
        switch direction {
        case .increment: goToYear(year + 1)
        case .decrement: goToYear(year - 1)
        @unknown default: break
        }
      }
      .accessibilityAction(named: Text(.statsPeriodThisYear)) { goToCurrentYear() }
      .accessibilityIdentifier("stats.year-picker")
      .frame(maxWidth: .infinity)
      .overlay(alignment: .leading) {
        EdgeChevronButton(
          icon: layoutDirection == .rightToLeft ? "chevron.right" : "chevron.left",
          label: .commonPreviousYear
        ) { goToYear(year - 1) }
      }
      .overlay(alignment: .trailing) {
        EdgeChevronButton(
          icon: layoutDirection == .rightToLeft ? "chevron.left" : "chevron.right",
          label: .commonNextYear
        ) { goToYear(year + 1) }
      }
      .padding(.horizontal, Spacing.xsm)
      .frame(minHeight: MonthPickerLayout.height)
      .contentShape(Rectangle())
      .onHorizontalSwipe(previous: { goToYear(year - 1) }, next: { goToYear(year + 1) })
      .sensoryFeedback(.impact(weight: .medium), trigger: year)
  }

  private func goToYear(_ target: Int) {
    monthContext.navigateTo(year: target, month: monthContext.displayMonth)
  }

  private func goToCurrentYear() {
    goToYear(Date.currentYearMonth().year)
  }
}
