import SwiftUI

/// Adds or changes one overtime rate: its percentage, and the days and hours it covers.
struct OvertimeRateSheet: View {
  /// Nil when adding a rate.
  let initial: OvertimeRate?
  /// What one overtime hour pays at a percentage.
  let pay: (Double) -> String
  /// The rate the agreement takes the percentage of, when that isn't the hourly wage.
  let premiumBase: String?
  let onSave: (OvertimeRate) -> Void
  let onDelete: (() -> Void)?
  let onCancel: () -> Void

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .body) private var percentWidth: CGFloat = 64
  @FocusState private var isPercentFocused: Bool
  @State private var rate: OvertimeRate
  /// The days to return to when the rate switches back from public holidays.
  @State private var weekDays: Set<Int>

  private static let newRate = OvertimeRate(
    days: .week(OvertimeRate.allDays, alsoOnHolidays: false), start: 21 * 60, end: 6 * 60,
    percent: 100)
  private static let quickPercentages: [Double] = [40, 50, 100]

  init(
    initial: OvertimeRate?,
    pay: @escaping (Double) -> String,
    premiumBase: String?,
    onSave: @escaping (OvertimeRate) -> Void,
    onDelete: (() -> Void)?,
    onCancel: @escaping () -> Void
  ) {
    self.initial = initial
    self.pay = pay
    self.premiumBase = premiumBase
    self.onSave = onSave
    self.onDelete = onDelete
    self.onCancel = onCancel
    let rate = initial ?? Self.newRate
    _rate = State(initialValue: rate)
    if case .week(let days, _) = rate.days {
      _weekDays = State(initialValue: days)
    } else {
      _weekDays = State(initialValue: OvertimeRate.allDays)
    }
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          percentGroup
          whenGroup
        }
        .padding(.vertical, Spacing.md)
        .tidexContainerMargins()
        .adaptiveContentWidth()
      }
      .scrollDismissesKeyboard(.interactively)
      .scrollBounceBehavior(.basedOnSize)
      .safeAreaInset(edge: .bottom, spacing: 0) {
        if let onDelete, !isPercentFocused {
          deleteGroup(onDelete)
            .tidexContainerMargins()
            .adaptiveContentWidth()
            .padding(.vertical, Spacing.xs)
            .background(TidexAppBackground())
        }
      }
      .background(TidexAppBackground())
      .navigationTitle(
        initial == nil
          ? String(localized: .settingsPayEditorOvertimeRateNewTitle)
          : String(localized: .settingsPayEditorOvertimeRateEditTitle)
      )
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbar }
    }
    .presentationContentInteraction(.scrolls)
  }

  private func deleteGroup(_ onDelete: @escaping () -> Void) -> some View {
    PaySettingsSection(title: nil) {
      Button(role: .destructive, action: onDelete) {
        Text(.settingsPayEditorOvertimeRateDelete)
          .font(.tidexBody)
          .foregroundStyle(Color.tidexError)
          .fixedSize(horizontal: false, vertical: true)
          .multilineTextAlignment(.leading)
          .padding(.horizontal, Spacing.md)
          .padding(.vertical, Spacing.xs)
          .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
          .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .accessibilityIdentifier("overtime-rate.delete")
    }
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button(String(localized: .commonCancel), action: onCancel)
    }
    ToolbarItem(placement: .confirmationAction) {
      Button(String(localized: .commonDone)) { onSave(rate) }
        .fontWeight(.semibold)
        .disabled(!rate.isValid)
        .accessibilityIdentifier("overtime-rate.done")
    }
    ToolbarItemGroup(placement: .keyboard) {
      Spacer()
      Button(String(localized: .commonDone)) { isPercentFocused = false }
        .fontWeight(.semibold)
    }
  }

  // MARK: - Percentage

  private var percentGroup: some View {
    PaySettingsSection(title: nil, footer: payFooter.map { Text(verbatim: $0) }) {
      OvertimeInputRow(title: .settingsPayEditorOvertimeRateExtra) { percentField }
      PaySettingsRowDivider()
      quickPercentages
        .padding(Spacing.sm)
    }
    .sensoryFeedback(.selection, trigger: rate.percent)
  }

  private var percentField: some View {
    HStack(spacing: Spacing.xxs) {
      Text(verbatim: "+")
        .font(.tidexTitle2)
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityHidden(true)
      // A text field already reads as one, so the tap that focuses it adds no button trait.
      // swiftlint:disable:next accessibility_trait_for_button
      TextField(
        "", value: $rate.percent,
        format: .number.precision(.fractionLength(0...2)).locale(.appLocale)
      )
      .font(.tidexTitle2)
      .foregroundStyle(Color.tidexBlueText)
      .multilineTextAlignment(.trailing)
      .keyboardType(.decimalPad)
      .monospacedDigit()
      .focused($isPercentFocused)
      .frame(idealWidth: percentWidth, maxWidth: percentWidth)
      .padding(.horizontal, Spacing.xs)
      .frame(minHeight: 44)
      .background(Color.tidexSurfaceSecondary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
      .tidexFieldOutline(isFocused: isPercentFocused, cornerRadius: CornerRadius.sm)
      // The whole box focuses the field, not just the number inside it.
      .contentShape(Rectangle())
      .onTapGesture { isPercentFocused = true }
      .accessibilityLabel(Text(.settingsPayEditorOvertimeRateExtra))
      .accessibilityIdentifier("overtime-rate.percent")
      Text(verbatim: "%")
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityHidden(true)
    }
  }

  private var quickPercentages: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.xs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
    return layout {
      ForEach(Self.quickPercentages, id: \.self) { value in
        PayPresetButton(title: OvertimeRateText.percent(value), isSelected: rate.percent == value) {
          isPercentFocused = false
          rate.percent = value
        }
      }
    }
  }

  private var payFooter: String? {
    var lines: [String] = []
    if rate.percent.isFinite, rate.percent > 0 {
      lines.append(String(localized: .settingsPayEditorOvertimeRatePays(pay(rate.percent))))
    }
    if let premiumBase {
      lines.append(String(localized: .settingsPayEditorOvertimeRatePremiumBase(premiumBase)))
    }
    return lines.isEmpty ? nil : lines.joined(separator: " ")
  }

}

// MARK: - When

extension OvertimeRateSheet {
  private var isHolidayRate: Bool { rate.days == .publicHolidays }

  private var whenGroup: some View {
    PaySettingsSection(title: .settingsPayEditorOvertimeRateWhen, footer: whenFooter) {
      let picker = Picker(
        String(localized: .settingsPayEditorOvertimeRateWhen),
        selection: Binding(
          get: { isHolidayRate },
          set: { holidays in
            rate.days = holidays ? .publicHolidays : .week(weekDays, alsoOnHolidays: false)
          })
      ) {
        Text(.settingsPayEditorOvertimeRateDaysAndTimes).tag(false)
        Text(.settingsPayEditorOvertimePublicHolidays).tag(true)
      }
      Group {
        if dynamicTypeSize.isAccessibilitySize {
          picker.pickerStyle(.menu)
            .labelsHidden()
            .tint(.tidexBlueText)
            .frame(minHeight: 44)
        } else {
          picker.pickerStyle(.segmented)
        }
      }
      .padding(Spacing.sm)
      .accessibilityIdentifier("overtime-rate.kind")

      whenRows
    }
  }

  @ViewBuilder
  private var whenRows: some View {
    if case .week(let days, let alsoOnHolidays) = rate.days {
      dayButtons(days)
        .padding(.horizontal, Spacing.sm)
        .padding(.bottom, Spacing.xs)
      PaySettingsRowDivider()
      allDayToggle
      if !rate.isAllDay { timeRows }
      if days != OvertimeRate.allDays {
        PaySettingsRowDivider()
        toggleRow(
          .settingsPayEditorOvertimeRateAlsoHolidays,
          isOn: Binding(
            get: { alsoOnHolidays },
            set: { rate.days = .week(days, alsoOnHolidays: $0) }),
          identifier: "overtime-rate.also-holidays")
      }
    } else {
      PaySettingsRowDivider()
      allDayToggle
      if !rate.isAllDay { timeRows }
    }
  }

  private var whenFooter: Text? {
    if case .week(let days, _) = rate.days, days.isEmpty {
      return Text(.settingsPayEditorOvertimeRatePickDay)
    }
    if isHolidayRate {
      return Text(
        rate.runsPastMidnight
          ? .settingsPayEditorOvertimeRateHolidayMidnight : .settingsPayEditorOvertimeRateHolidays)
    }
    return rate.runsPastMidnight ? Text(.settingsPayEditorOvertimeRateNextDay) : nil
  }

  private func dayButtons(_ days: Set<Int>) -> some View {
    WeekdayButtons(selection: days) { day in
      var next = days
      if next.contains(day) { next.remove(day) } else { next.insert(day) }
      weekDays = next
      if case .week(_, let alsoOnHolidays) = rate.days {
        rate.days = .week(next, alsoOnHolidays: alsoOnHolidays)
      }
    }
    .sensoryFeedback(.selection, trigger: days)
  }

  private var allDayToggle: some View {
    toggleRow(
      .settingsPayEditorOvertimeAllDay,
      isOn: Binding(
        get: { rate.isAllDay },
        set: { allDay in
          rate.start = allDay ? 0 : 18 * 60
          rate.end = OvertimeRate.dayMinutes
        }),
      identifier: "overtime-rate.all-day")
  }

  @ViewBuilder
  private var timeRows: some View {
    PaySettingsRowDivider()
    timeRow(.commonStart, minutes: \.start, identifier: "overtime-rate.start")
    PaySettingsRowDivider()
    timeRow(.commonEnd, minutes: \.end, identifier: "overtime-rate.end")
  }

  private func timeRow(
    _ title: LocalizedStringResource, minutes: WritableKeyPath<OvertimeRate, Int>,
    identifier: String
  ) -> some View {
    PaySettingsRow(title: title) {
      DatePicker(
        String(localized: title),
        selection: Binding(
          get: { Self.date(minutes: rate[keyPath: minutes]) },
          set: { date in
            let value = Self.minutes(of: date)
            // An end at midnight is the end of the day.
            rate[keyPath: minutes] =
              minutes == \.end && value == 0 ? OvertimeRate.dayMinutes : value
          }),
        displayedComponents: .hourAndMinute
      )
      .labelsHidden()
      .tint(.tidexBlueText)
      .accessibilityIdentifier(identifier)
    }
  }

  private func toggleRow(
    _ title: LocalizedStringResource, isOn: Binding<Bool>, identifier: String
  ) -> some View {
    Toggle(isOn: isOn) {
      Text(title)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
    }
    .tint(.tidexBrandPrimary)
    .padding(.horizontal, Spacing.md)
    .frame(minHeight: 52)
    .padding(.vertical, dynamicTypeSize.isAccessibilitySize ? Spacing.xs : 0)
    .accessibilityIdentifier(identifier)
  }

  private static let referenceDay = Calendar.gregorianCurrent.startOfDay(for: .now)

  private static func date(minutes: Int) -> Date {
    let minutes = minutes % OvertimeRate.dayMinutes
    return Calendar.gregorianCurrent.date(
      bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: referenceDay)
      ?? referenceDay
  }

  private static func minutes(of date: Date) -> Int {
    let parts = Calendar.gregorianCurrent.dateComponents([.hour, .minute], from: date)
    return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
  }
}
