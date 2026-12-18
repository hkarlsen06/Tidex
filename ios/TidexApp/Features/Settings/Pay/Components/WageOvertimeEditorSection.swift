import SwiftUI

/// Overtime for one pay entry: when it starts, what each overtime hour pays, and the
/// agreement's set dates.
struct OvertimeEditorSection: View {
  @Binding var draft: WageEditorDraft
  let currency: String

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .body) private var thresholdWidth: CGFloat = 56
  @FocusState private var focusedHours: HoursField?
  @State private var editing: Editing?

  private enum HoursField: Hashable {
    case weekly, daily
  }

  private enum Editing: Identifiable {
    case new
    case row(OvertimeRates.Row)

    var id: String {
      switch self {
      case .new: "new"
      case .row(let row): row.id.uuidString
      }
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      header

      if draft.overtimeEnabled {
        VStack(alignment: .leading, spacing: Spacing.lg) {
          thresholdGroup
          dailyGroup
          ratesGroup
          supplementsGroup
          calendarGroup
        }
        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      }
    }
    .tidexContainerMargins()
    .motionAnimation(.feedback, value: draft.overtimeEnabled, reduceMotion: reduceMotion)
    .motionAnimation(.feedback, value: draft.countsOvertimePerDay, reduceMotion: reduceMotion)
    .toolbar {
      if focusedHours != nil {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button(String(localized: .commonDone)) { focusedHours = nil }
            .fontWeight(.semibold)
        }
      }
    }
    .sheet(item: $editing) { editing in
      rateSheet(editing)
    }
  }

  /// The description is part of the toggle's label, so the switch sits level with both lines.
  private var header: some View {
    Toggle(
      isOn: Binding(get: { draft.overtimeEnabled }, set: { draft.setOvertimeEnabled($0) })
    ) {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(.settingsPayEditorOvertimeTitle)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexTextPrimary)
        Text(.settingsPayEditorOvertimeDescription)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .tint(.tidexBrandPrimary)
    .accessibilityIdentifier("pay-settings.overtime-toggle")
  }

  // MARK: - Threshold

  private var thresholdGroup: some View {
    PaySettingsSection(title: nil, footer: Text(.settingsPayEditorOvertimeWeekFooter)) {
      OvertimeInputRow(title: .settingsPayEditorOvertimeAfter) {
        hoursEntry(
          field: hoursField(
            $draft.overtimeThresholdHours, field: .weekly,
            label: .settingsPayEditorOvertimeAfter, identifier: "pay-settings.overtime-threshold"),
          unit: .settingsPayEditorOvertimeHoursPerWeek)
      }
    }
  }

  // MARK: - Rates

  private var ratesGroup: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      PaySettingsSection(title: .settingsPayEditorOvertimeRatesTitle, footer: ratesFooter) {
        rateRows
        addRateButton
      }
      problemLabel
    }
  }

  private var rateRows: some View {
    ForEach(Array(OvertimeRates.rows(draft.overtimeRules).enumerated()), id: \.element.id) {
      index, row in
      OvertimeRateRow(
        title: row.rate.map(OvertimeRateText.title) ?? OvertimeRateText.days(row.rule.days),
        subtitle: row.rate.map(OvertimeRateText.subtitle)
          ?? "\(row.rule.from)\u{2013}\(row.rule.to)",
        percent: OvertimeRateText.percent(row.rule.percent),
        pay: hourlyPay(row.rule.percent)
      ) {
        editing = .row(row)
      }
      .accessibilityIdentifier("pay-settings.overtime-rate.\(index)")
      PaySettingsRowDivider()
    }
  }

  private var addRateButton: some View {
    Button {
      editing = .new
    } label: {
      Label {
        Text(.settingsPayEditorOvertimeAddRate)
      } icon: {
        Image(systemName: "plus")
      }
      .font(.tidexBody)
      .foregroundStyle(Color.tidexBlueText)
      .padding(.horizontal, Spacing.md)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityIdentifier("pay-settings.overtime-add-rate")
  }

  @ViewBuilder
  private var problemLabel: some View {
    if let problem {
      Label {
        Text(verbatim: problem)
      } icon: {
        Image(systemName: "exclamationmark.triangle.fill")
      }
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexWarning)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Spacing.md)
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("pay-settings.overtime-problem")
    }
  }

  private var ratesFooter: Text {
    var lines = [String(localized: .settingsPayEditorOvertimeRatesFooter)]
    if OvertimeRates.hasOverlap(draft.overtimeRules.map { $0.toRule() }) {
      lines.append(String(localized: .settingsPayEditorOvertimeOverlapFooter))
    }
    return Text(verbatim: lines.joined(separator: " "))
  }

  /// Why the entry can't be saved yet, in the words of the setting to fix.
  private var problem: String? {
    let hours = draft.overtimeThresholdHours
    guard hours.isFinite, hours > 0 else {
      return String(localized: .settingsPayEditorOvertimeThresholdMissing)
    }
    if let daily = draft.overtimeDailyThresholdHours,
      !PayLimits.dailyOvertimeHours.closed.contains(daily)
    {
      let range = PayLimits.dailyOvertimeHours
      return String(
        localized: .settingsPayEditorOvertimeDailyThresholdInvalid(
          range.min.formatted(.number.locale(.appLocale)),
          range.max.formatted(.number.locale(.appLocale))))
    }
    let rules = draft.overtimeRules.map { $0.toRule() }
    guard rules.allSatisfy(OvertimeConfig.isValidRule) else {
      return String(localized: .settingsPayEditorOvertimeUnreadable)
    }
    switch OvertimeRates.firstGap(in: rules) {
    case .day(let day, let start, let end):
      let name = OnboardingWeekday.name(for: day)
      let hours =
        start == 0 && end == OvertimeRate.dayMinutes
        ? name : "\(name) \(OvertimeRateText.time(start, end))"
      return String(localized: .settingsPayEditorOvertimeGap(hours))
    case .publicHolidays:
      return String(localized: .settingsPayEditorOvertimeHolidayGap)
    case nil:
      return nil
    }
  }

  private func hourlyPay(_ percent: Double) -> String {
    PaySettingsSummary(currency: currency).perHour(
      OvertimeRates.hourlyPay(
        percent: percent, wage: draft.hourlyWage, config: draft.overtimeConfig))
  }

  private func rateSheet(_ editing: Editing) -> some View {
    let row: OvertimeRates.Row? =
      if case .row(let row) = editing { row } else { nil }
    let premiumBase = OvertimeRates.premiumBase(
      wage: draft.hourlyWage, config: draft.overtimeConfig)
    return OvertimeRateSheet(
      initial: row.map { $0.rate ?? Self.fallbackRate(for: $0.rule) },
      pay: hourlyPay,
      premiumBase: premiumBase.map(PaySettingsSummary(currency: currency).perHour),
      onSave: { rate in
        if row == nil || row?.rate != rate {
          draft.overtimeRules = OvertimeRates.replacing(row, with: rate, in: draft.overtimeRules)
        }
        self.editing = nil
      },
      onDelete: row.map { row in
        {
          draft.overtimeRules = OvertimeRates.replacing(row, with: nil, in: draft.overtimeRules)
          self.editing = nil
        }
      },
      onCancel: { self.editing = nil }
    )
  }

  /// A starting point for a rule whose times payroll can't read.
  private static func fallbackRate(for rule: OvertimeRuleDraft) -> OvertimeRate {
    OvertimeRate(
      days: .week(
        rule.days.isEmpty ? OvertimeRate.allDays : rule.days,
        alsoOnHolidays: rule.appliesOnHolidays),
      start: 0, end: OvertimeRate.dayMinutes, percent: rule.percent > 0 ? rule.percent : 50)
  }

}

// MARK: - Daily limit, supplements and set dates

extension OvertimeEditorSection {

  // MARK: - Daily limit

  /// The switch for a daily limit, and its hours once it is on. Off removes the limit.
  private var dailyGroup: some View {
    PaySettingsSection(title: nil, footer: Text(.settingsPayEditorOvertimeDailyFooter)) {
      Toggle(isOn: $draft.countsOvertimePerDay) {
        Text(.settingsPayEditorOvertimeDaily)
          .font(.tidexBody)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .tint(.tidexBrandPrimary)
      .padding(.horizontal, Spacing.md)
      .frame(minHeight: 52)
      .accessibilityIdentifier("pay-settings.overtime-daily-toggle")

      if draft.countsOvertimePerDay {
        PaySettingsRowDivider()
        // The row reads like the weekly one. The field's label tells VoiceOver which limit it is.
        OvertimeInputRow(title: .settingsPayEditorOvertimeAfter) {
          hoursEntry(
            field: hoursField(
              Binding(
                get: {
                  draft.overtimeDailyThresholdHours ?? WageEditorDraft.defaultDailyOvertimeHours
                },
                set: { draft.overtimeDailyThresholdHours = $0 }),
              field: .daily, label: .settingsPayEditorOvertimeDailyAfter,
              identifier: "pay-settings.overtime-daily-threshold"),
            unit: .settingsPayEditorOvertimeHoursPerDay)
        }
      }
    }
  }

  private func hoursEntry<Field: View>(
    field: Field, unit: LocalizedStringResource
  ) -> some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
    return layout {
      field

      Text(unit)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func hoursField(
    _ hours: Binding<Double>, field: HoursField, label: LocalizedStringResource,
    identifier: String
  ) -> some View {
    // A text field already reads as one, so the tap that focuses it adds no button trait.
    TextField(
      "", value: hours,
      format: .number.precision(.fractionLength(0...2)).locale(.appLocale)
    )
    .font(.tidexBodyMedium)
    .foregroundStyle(Color.tidexBlueText)
    .multilineTextAlignment(.trailing)
    .keyboardType(.decimalPad)
    .monospacedDigit()
    .focused($focusedHours, equals: field)
    .frame(idealWidth: thresholdWidth, maxWidth: thresholdWidth)
    .padding(.horizontal, Spacing.xs)
    .frame(minHeight: 44)
    .background(Color.tidexSurfaceSecondary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
    .tidexFieldOutline(isFocused: focusedHours == field, cornerRadius: CornerRadius.sm)
    // The whole box focuses the field, not just the number inside it.
    .contentShape(Rectangle())
    .onTapGesture { focusedHours = field }
    .accessibilityLabel(Text(label))
    .accessibilityIdentifier(identifier)
  }

  // MARK: - Supplements

  @ViewBuilder
  private var supplementsGroup: some View {
    if draft.retainedSupplements == nil {
      PaySettingsSection(
        title: nil,
        footer: Text(
          draft.retainSupplements
            ? .settingsPayEditorOvertimeKeepSupplementsOn
            : .settingsPayEditorOvertimeKeepSupplementsOff)
      ) {
        Toggle(isOn: $draft.retainSupplements) {
          Text(.settingsPayEditorOvertimeKeepSupplements)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextPrimary)
        }
        .tint(.tidexBrandPrimary)
        .padding(.horizontal, Spacing.md)
        .frame(minHeight: 52)
        .accessibilityIdentifier("pay-settings.overtime-keep-supplements")
      }
    } else {
      Text(.settingsPayEditorOvertimeAgreementSupplements)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Spacing.md)
    }
  }

  // MARK: - Calendar rules

  @ViewBuilder
  private var calendarGroup: some View {
    let rules = draft.overtimeRules.filter(\.isCalendarRule)
    if !rules.isEmpty {
      PaySettingsSection(
        title: .settingsPayEditorOvertimeAgreementDates,
        footer: Text(.settingsPayEditorOvertimeAgreementDatesFooter)
      ) {
        ForEach(Array(rules.enumerated()), id: \.element.id) { index, rule in
          if index > 0 { PaySettingsRowDivider() }
          OvertimeCalendarRow(
            rule: rule, percent: OvertimeRateText.percent(rule.percent),
            pay: hourlyPay(rule.percent)
          )
          .accessibilityIdentifier("pay-settings.overtime-dates.\(index)")
        }
      }
    }
  }
}
