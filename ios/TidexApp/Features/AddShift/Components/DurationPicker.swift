import SwiftUI

/// Picker for selecting the end condition of a recurring shift
/// Options: indefinite, X months, X years, or specific end date
struct DurationPicker: View {
  @Binding var endCondition: EndCondition?

  @State private var durationType: DurationType = .indefinite
  @State private var monthsValue: Int = 6
  @State private var yearsValue: Int = 1
  // swiftlint:disable:next explicit_type_interface no_magic_numbers type_contents_order
  @State private var endDate = Date().addingTimeInterval(180 * 24 * 60 * 60)  // 6 months ahead

  private enum DurationType: CaseIterable, Hashable {
    case indefinite
    case months
    case years
    case endDate

    var title: LocalizedStringResource {
      switch self {
      case .indefinite: .addShiftDurationIndefinite
      case .months: .addShiftDurationMonths
      case .years: .addShiftDurationYears
      case .endDate: .addShiftDurationEndDate
      }
    }
  }

  private var selection: Binding<DurationType> {
    Binding(
      get: { durationType },
      set: { type in
        durationType = type
        updateEndCondition()
      })
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.addShiftDuration)
        .font(.tidexLabelStrong)
        .foregroundStyle(Color.tidexTextMuted)
        .textCase(.uppercase)
        .labelInset(CornerRadius.field)
        .accessibilityAddTraits(.isHeader)

      AdaptiveCalendarPicker(
        selection: selection,
        options: DurationType.allCases.map { CalendarPickerOption(value: $0, title: $0.title) }
      )
      .accessibilityElement(children: .contain)
      .accessibilityLabel(Text(.addShiftDuration))

      switch durationType {
      case .indefinite:
        IndefiniteDescription()

      case .months:
        DurationValueSlider(
          value: $monthsValue, range: 1...24,
          label: .addShiftDurationMonths, valueLabel: .addShiftMonthPlural(monthsValue),
          onValueChange: updateEndCondition)

      case .years:
        DurationValueSlider(
          value: $yearsValue, range: 1...5,
          label: .addShiftDurationYears, valueLabel: .addShiftYearPlural(yearsValue),
          onValueChange: updateEndCondition)

      case .endDate:
        EndDatePicker(date: $endDate, onDateChange: updateEndCondition)
      }
    }
    .onAppear {
      initializeFromEndCondition()
    }
    // Starting fresh or restoring a draft changes the condition from outside.
    .onChange(of: endCondition) {
      initializeFromEndCondition()
    }
  }

  // MARK: - Helpers

  private func initializeFromEndCondition() {
    switch endCondition {
    case .none:
      durationType = .indefinite

    case .months(let value):
      durationType = .months
      monthsValue = value

    case .years(let value):
      durationType = .years
      yearsValue = value

    case .endDate(let dateString):
      durationType = .endDate
      if let date = Date.fromISODateString(dateString) {
        endDate = date
      }
    }
  }

  private func updateEndCondition() {
    switch durationType {
    case .indefinite:
      endCondition = nil

    case .months:
      endCondition = .months(value: monthsValue)

    case .years:
      endCondition = .years(value: yearsValue)

    case .endDate:
      endCondition = .endDate(date: endDate.toISODateString())
    }
  }
}

// MARK: - Indefinite Description

private struct IndefiniteDescription: View {
  @ScaledMetric(relativeTo: .title3) private var iconSize: CGFloat = 20

  var body: some View {
    HStack {
      Image(systemName: "infinity")
        .font(.system(size: iconSize))
        .foregroundStyle(Color.tidexBlueText)
        .accessibilityHidden(true)

      Text(.addShiftIndefiniteHint)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .tidexRowSurface(cornerRadius: CornerRadius.lg, fillColor: .tidexSurfaceSecondary)
  }
}

private struct DurationValueSlider: View {
  @Binding var value: Int
  let range: ClosedRange<Double>
  let label: LocalizedStringResource
  let valueLabel: LocalizedStringResource
  let onValueChange: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(valueLabel)
        .font(.tidexButton)
        .monospacedDigit()
        .foregroundStyle(Color.tidexTextPrimary)
        .accessibilityHidden(true)

      Slider(
        value: Binding(
          get: { Double(value) },
          set: { newValue in
            value = Int(newValue)
            onValueChange()
          }
        ), in: range, step: 1
      )
      .tint(.tidexBlue)
      .accessibilityLabel(Text(label))
      .accessibilityValue(Text(valueLabel))
    }
    .padding(Spacing.md)
    .tidexRowSurface(cornerRadius: CornerRadius.lg, fillColor: .tidexSurfaceSecondary)
  }
}

// MARK: - End Date Picker

private struct EndDatePicker: View {
  @Binding var date: Date
  let onDateChange: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.addShiftDurationEndDate)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      DatePicker(
        String(localized: .addShiftDurationEndDate),
        selection: $date,
        in: Date()...,
        displayedComponents: .date
      )
      .datePickerStyle(.graphical)
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .tint(.tidexBlue)
      .onChange(of: date) { _, _ in
        onDateChange()
      }
    }
    .padding(Spacing.md)
    .tidexRowSurface(cornerRadius: CornerRadius.lg, fillColor: .tidexSurfaceSecondary)
  }
}

// MARK: - Preview

#Preview {
  ScrollView {
    VStack(spacing: Spacing.mlg) {
      DurationPicker(endCondition: .constant(.months(value: 6)))
      DurationPicker(endCondition: .constant(nil))
    }
    .padding()
  }
  .background(Color.tidexBackground)
}
