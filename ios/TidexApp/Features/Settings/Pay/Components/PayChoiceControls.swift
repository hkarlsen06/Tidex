import SwiftUI

/// One option in a list where exactly one is chosen, marked with a checkmark.
struct PayChoiceRow: View {
  let title: String
  var subtitle: String?
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: Spacing.sm) {
        VStack(alignment: .leading, spacing: Spacing.micro) {
          Text(title)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextPrimary)
            .fixedSize(horizontal: false, vertical: true)
          if let subtitle {
            Text(subtitle)
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexTextSecondary)
              .fixedSize(horizontal: false, vertical: true)
          }
        }
        Spacer(minLength: Spacing.xs)
        Image(systemName: "checkmark")
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexBlueText)
          .opacity(isSelected ? 1 : 0)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
    .sensoryFeedback(.selection, trigger: isSelected) { _, new in new }
  }
}

/// Days of the month in a seven-column grid, as Reminders shows a monthly repeat. Day 31 stands
/// for the last day of every month, so it gets its own wide cell.
struct DayOfMonthGrid: View {
  @Binding var selection: Int
  var days: ClosedRange<Int> = 1...31
  /// What VoiceOver reads for a day, such as "12th of each month".
  let label: (Int) -> String

  @ScaledMetric(relativeTo: .body) private var cellHeight: CGFloat = 44

  private var numbered: [Int] { Array(1...min(days.upperBound, 30)) }
  private var offersLastDay: Bool { days.upperBound >= 31 }

  var body: some View {
    Grid(horizontalSpacing: Spacing.xxs, verticalSpacing: Spacing.xxs) {
      ForEach(Array(stride(from: 0, to: numbered.count, by: 7)), id: \.self) { start in
        GridRow {
          ForEach(numbered[start..<min(start + 7, numbered.count)], id: \.self) { day in
            cell(day, title: Text(verbatim: "\(day)"))
          }
          if offersLastDay, start + 7 >= numbered.count {
            cell(31, title: Text(.settingsPayPaydayLastDayCell))
              .gridCellColumns(7 - (numbered.count - start))
          }
        }
      }
    }
    .padding(Spacing.sm)
    // Seven columns stop fitting past this size, so the grid caps its text as Calendar does.
    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
  }

  private func cell(_ day: Int, title: Text) -> some View {
    let isSelected = selection == day
    let isEnabled = days.contains(day)
    return Button {
      selection = day
    } label: {
      title
        .font(isSelected ? .tidexBodyMedium : .tidexBody)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .foregroundStyle(isSelected ? Color.tidexTextOnBrand : Color.tidexTextPrimary)
        .frame(maxWidth: .infinity, minHeight: cellHeight)
        .background {
          if isSelected {
            RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
              .fill(Color.tidexBlue)
          }
        }
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(!isEnabled)
    .opacity(isEnabled ? 1 : 0.3)
    .accessibilityLabel(label(day))
    .accessibilityAddTraits(isSelected ? .isSelected : [])
    .accessibilityIdentifier("pay-settings.day.\(day)")
    .sensoryFeedback(.selection, trigger: isSelected) { _, new in new }
  }
}

/// Off, November or December, as a segmented control.
struct HalfTaxMonthPicker: View {
  @Binding var selection: Int?

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayGlobalHalfTaxMonth)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
      Picker(String(localized: .settingsPayGlobalHalfTaxMonth), selection: $selection) {
        Text(.settingsPayGlobalHalfTaxMonthOff).tag(nil as Int?)
        Text(.settingsPayGlobalHalfTaxMonthNovember).tag(11 as Int?)
        Text(.settingsPayGlobalHalfTaxMonthDecember).tag(12 as Int?)
      }
      .pickerStyle(.segmented)
      .accessibilityIdentifier("pay-settings.half-tax-month")
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.sm)
    .sensoryFeedback(.selection, trigger: selection)
  }
}
