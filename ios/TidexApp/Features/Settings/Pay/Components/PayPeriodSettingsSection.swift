import SwiftUI

/// Lets the user choose how a job groups worked hours into payouts.
/// Every change is saved through `onUpdate`.
struct PayPeriodSettingsSection: View {
  let jobId: String?
  /// The saved period with the job's paydays. The example and the payout month choice use the
  /// payday in effect for the period that contains today.
  let schedule: PayoutSchedule
  let onUpdate: (PayPeriod) async -> Void

  private enum Kind: Hashable {
    case calendarMonth
    case customMonthly
    case biweekly
  }

  @State private var kind: Kind = .calendarMonth
  @State private var startDay = 16
  @State private var payoutMonthOffset = 0
  @State private var periodEnd = Date()
  @State private var payoutDelayDays = 5

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      PaySettingsPickerRow(title: .settingsPayPeriodTitle, selection: $kind) {
        Text(.settingsPayPeriodCalendarMonth).tag(Kind.calendarMonth)
        Text(.settingsPayPeriodCustomMonthly).tag(Kind.customMonthly)
        Text(.settingsPayPeriodBiweekly).tag(Kind.biweekly)
      }

      kindOptions

      if let exampleText {
        Text(exampleText)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, Spacing.md)
          .padding(.bottom, Spacing.sm)
      }
    }
    .onAppear { load(schedule.period) }
    .onChange(of: jobId) { _, _ in load(schedule.period) }
    .onChange(of: draft) { _, newValue in
      guard newValue != schedule.period else { return }
      Task { await onUpdate(newValue) }
    }
    .sensoryFeedback(.selection, trigger: draft) { _, new in new != schedule.period }
  }

  @ViewBuilder private var kindOptions: some View {
    switch kind {
    case .calendarMonth:
      EmptyView()

    case .customMonthly:
      PaySettingsRowDivider()
      PaySettingsPickerRow(title: .settingsPayPeriodStartDay, selection: $startDay) {
        ForEach(2...PayPeriod.startDayRange.upperBound, id: \.self) { day in
          Text(.settingsPayPeriodStartDayOption(Self.ordinal(day))).tag(day)
        }
      }
      // A payday on or before the period's last day is always paid the month after.
      if PayoutSchedule.canPayInEndMonth(startDay: startDay, payrollDay: shownPayrollDay) {
        PaySettingsRowDivider()
        PaySettingsPickerRow(title: .settingsPayPeriodPayoutMonth, selection: $payoutMonthOffset) {
          Text(.settingsPayPeriodPayoutSameMonth).tag(0)
          Text(.settingsPayPeriodPayoutNextMonth).tag(1)
        }
      }

    case .biweekly:
      PaySettingsRowDivider()
      PaySettingsRow(title: .settingsPayPeriodLastPeriodEnd) {
        DatePicker(
          String(localized: .settingsPayPeriodLastPeriodEnd),
          selection: $periodEnd,
          displayedComponents: .date
        )
        .labelsHidden()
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
      }
    }
  }

  private var draft: PayPeriod {
    switch kind {
    case .calendarMonth:
      return .calendarMonth

    case .customMonthly:
      return .monthly(startDay: startDay, payoutMonthOffset: payoutMonthOffset)

    case .biweekly:
      return .biweekly(anchorEnd: periodEnd.toISODateString(), payoutDelayDays: payoutDelayDays)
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

  private var draftSchedule: PayoutSchedule {
    PayoutSchedule(
      periods: .always(draft), payrollDay: schedule.payrollDay,
      paydayHistory: schedule.paydayHistory)
  }

  private var shownWindow: PayWindow? {
    draftSchedule.window(containing: Date().toISODateString())
  }

  private var shownPayrollDay: Int {
    shownWindow.map { draftSchedule.payrollDay(forWindowEnding: $0.end) } ?? schedule.payrollDay
  }

  /// "Work from 16 August to 15 September is paid on 25 September." for the period containing
  /// today. Full month names, because Norwegian short names end in a period.
  private var exampleText: String? {
    guard let window = shownWindow,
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

extension Date {
  fileprivate func addingDays(_ days: Int) -> Date {
    Calendar.gregorianCurrent.date(byAdding: .day, value: days, to: self) ?? self
  }
}
