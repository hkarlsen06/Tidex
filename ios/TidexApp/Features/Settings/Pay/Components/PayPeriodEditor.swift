import SwiftUI

/// How a job groups worked days into payouts.
struct PayPeriodEditor: View {
  @Binding var period: PayPeriod
  /// The payday the example and the payout month choice use.
  let payrollDay: Int

  private enum Kind: Hashable, CaseIterable {
    case calendarMonth
    case customMonthly
    case biweekly

    var title: LocalizedStringResource {
      switch self {
      case .calendarMonth: .settingsPayPeriodCalendarMonth
      case .customMonthly: .settingsPayPeriodCustomMonthly
      case .biweekly: .settingsPayPeriodBiweekly
      }
    }

    var accessibilityID: String {
      switch self {
      case .calendarMonth: "calendar-month"
      case .customMonthly: "custom-monthly"
      case .biweekly: "biweekly"
      }
    }
  }

  @State private var kind: Kind = .calendarMonth
  @State private var startDay = 16
  @State private var payoutMonthOffset = 0
  @State private var periodEnd = Date()
  @State private var payoutDelayDays = 5

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.lg) {
      PaySettingsSection(title: .settingsPayPeriodTitle) {
        ForEach(Kind.allCases, id: \.self) { option in
          if option != .calendarMonth { PaySettingsRowDivider() }
          PayChoiceRow(title: String(localized: option.title), isSelected: kind == option) {
            kind = option
          }
          .accessibilityIdentifier("pay-period.\(option.accessibilityID)")
        }
      }
      kindOptions
      if let exampleText {
        Text(exampleText)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, Spacing.md)
          .accessibilityIdentifier("pay-period.example")
      }
    }
    .onAppear { load(period) }
    .onChange(of: draft) { _, newValue in period = newValue }
  }

  @ViewBuilder private var kindOptions: some View {
    switch kind {
    case .calendarMonth:
      EmptyView()

    case .customMonthly:
      PaySettingsSection(title: .settingsPayPeriodStartDay) {
        DayOfMonthGrid(selection: $startDay, days: 2...PayPeriod.startDayRange.upperBound) {
          String(localized: .settingsPayPeriodStartDayOption(Self.ordinal($0)))
        }
      }
      // A payday on or before the period's last day is always paid the month after.
      if PayoutSchedule.canPayInEndMonth(startDay: startDay, payrollDay: payrollDay) {
        PaySettingsSection(title: .settingsPayPeriodPayoutMonth) {
          PayChoiceRow(
            title: String(localized: .settingsPayPeriodPayoutSameMonth),
            isSelected: payoutMonthOffset == 0
          ) { payoutMonthOffset = 0 }
          PaySettingsRowDivider()
          PayChoiceRow(
            title: String(localized: .settingsPayPeriodPayoutNextMonth),
            isSelected: payoutMonthOffset == 1
          ) { payoutMonthOffset = 1 }
        }
      }

    case .biweekly:
      PaySettingsSection(title: nil) {
        PaySettingsRow(title: .settingsPayPeriodLastPeriodEnd) {
          DatePicker(
            String(localized: .settingsPayPeriodLastPeriodEnd),
            selection: $periodEnd,
            displayedComponents: .date
          )
          .labelsHidden()
          .tint(.tidexBlueText)
        }
        PaySettingsRowDivider()
        PaySettingsRow(title: .settingsPayPeriodPayday) {
          DatePicker(
            String(localized: .settingsPayPeriodPayday),
            selection: paydayBinding,
            in: periodEnd...(periodEnd.addingDays(PayPeriod.payoutDelayRange.upperBound)),
            displayedComponents: .date
          )
          .labelsHidden()
          .tint(.tidexBlueText)
        }
      }
    }
  }

  private var draft: PayPeriod {
    switch kind {
    case .calendarMonth:
      .calendarMonth
    case .customMonthly:
      .monthly(startDay: startDay, payoutMonthOffset: payoutMonthOffset)
    case .biweekly:
      .biweekly(anchorEnd: periodEnd.toISODateString(), payoutDelayDays: payoutDelayDays)
    }
  }

  private var paydayBinding: Binding<Date> {
    Binding(
      get: { periodEnd.addingDays(payoutDelayDays) },
      set: { newValue in
        let days =
          PayPeriodCalendar.daysBetween(periodEnd.toISODateString(), newValue.toISODateString())
          ?? payoutDelayDays
        payoutDelayDays = min(max(days, 0), PayPeriod.payoutDelayRange.upperBound)
      }
    )
  }

  /// "Work from 16 August to 15 September is paid on 25 September." for the period containing
  /// today. Full month names, because Norwegian short names end in a period.
  private var exampleText: String? {
    let schedule = PayoutSchedule(
      periods: .always(draft), payrollDay: payrollDay, paydayHistory: [])
    guard let window = schedule.window(containing: Date().toISODateString()),
      let start = Date.fromISODateString(window.start),
      let end = Date.fromISODateString(window.end)
    else {
      return nil
    }
    let format = Date.FormatStyle.dateTime.day().month(.wide).calendar(.gregorian)
    return String(
      localized: .settingsPayPeriodExample(
        start.formatted(format), end.formatted(format), window.adjustedPayoutDate.formatted(format))
    )
  }

  /// Sets the controls from the saved value. Options that are not selected keep sensible
  /// defaults (the 16th, a period ending last Sunday paid that Friday) for when the user switches.
  private func load(_ period: PayPeriod) {
    startDay = 16
    payoutMonthOffset = 0
    periodEnd = Self.mostRecentSunday()
    payoutDelayDays = 5

    switch period {
    case .monthly(let day, let offset):
      kind = day == 1 ? .calendarMonth : .customMonthly
      if day != 1 {
        startDay = day
        payoutMonthOffset = offset
      }

    case .biweekly(let anchorEnd, let delay):
      kind = .biweekly
      periodEnd = Date.fromISODateString(anchorEnd) ?? periodEnd
      payoutDelayDays = delay
    }
  }

  private static func mostRecentSunday(from date: Date = Date()) -> Date {
    let calendar = Calendar.gregorianCurrent
    let weekday = calendar.component(.weekday, from: date)  // 1 = Sunday
    return calendar.startOfDay(for: date).addingDays(-(weekday - 1))
  }

  private static func ordinal(_ day: Int) -> String {
    guard !Locale.current.isNorwegian else { return "\(day)" }
    switch day % 100 {
    case 11, 12, 13:
      return "\(day)th"

    default:
      let suffixes = [1: "st", 2: "nd", 3: "rd"]
      return "\(day)\(suffixes[day % 10] ?? "th")"
    }
  }
}

extension PayPeriod {
  /// The period's name, as the Pay period row shows it.
  var title: String {
    switch self {
    case .monthly(1, _): String(localized: .settingsPayPeriodCalendarMonth)
    case .monthly(let day, _):
      String(localized: .settingsPayPeriodStartsOn(PaydayText.day(day)))
    case .biweekly: String(localized: .settingsPayPeriodBiweekly)
    }
  }
}

extension Date {
  fileprivate func addingDays(_ days: Int) -> Date {
    Calendar.gregorianCurrent.date(byAdding: .day, value: days, to: self) ?? self
  }
}
