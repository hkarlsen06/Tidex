import SwiftUI

/// Records a new payday from a chosen pay window, or fixes the payday of the stretch that pays
/// it. Monthly pay only, since two-weekly pay sets its paydays with the pay period.
struct PaydayChangeSheet: View {
  let saveError: String?
  let onSave: (PaydayTimeline) async -> Bool
  let onCancel: () -> Void

  @State private var draft: PaydayChangeDraft
  @State private var isSaving = false

  init(
    timeline: PaydayTimeline, period: PayPeriod, today: Date = Date(), saveError: String? = nil,
    onSave: @escaping (PaydayTimeline) async -> Bool, onCancel: @escaping () -> Void
  ) {
    self.saveError = saveError
    self.onSave = onSave
    self.onCancel = onCancel
    _draft = State(
      initialValue: PaydayChangeDraft(
        current: timeline, period: period, today: today.toISODateString()))
  }

  private var isFixing: Bool { draft.mode == .fix }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: Spacing.lg) {
          choices
          ForEach(draft.payoutGaps, id: \.month) { gap in
            gapPreview(gap)
          }
          if draft.exceedsHistoryLimit {
            PayEditorErrorBanner(
              message: String(localized: .settingsPayPaydayLimit(PaydayChange.historyLimit)))
          } else if let saveError {
            PayEditorErrorBanner(message: saveError)
          }
          modeButton
        }
        .padding(Spacing.md)
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(
        String(localized: isFixing ? .settingsPayEditorFixMistake : .settingsPayPaydayChangeTitle)
      )
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbarContent }
      .interactiveDismissDisabled(isSaving)
    }
  }

  private var choices: some View {
    PaySettingsSection(title: nil, footer: footer) {
      PayrollDayPickerRow(
        selection: $draft.newDay,
        title: isFixing ? .settingsPayPaydayCorrectDay : .settingsPayPaydayNewDay)
      PaySettingsRowDivider()
      PaySettingsRow(title: isFixing ? .settingsPayPaydayFixFor : .settingsPayPaydayStartsWith) {
        Picker(String(localized: .settingsPayPaydayStartsWith), selection: $draft.windowStart) {
          ForEach(draft.windowOptions, id: \.start) { window in
            Text(PaydayText.window(paidOnNewDay(window))).tag(window.start)
          }
        }
        .labelsHidden()
        .pickerStyle(.menu)
        .tint(.tidexTextSecondary)
        .sensoryFeedback(.selection, trigger: draft.windowStart)
      }
      if isFixing {
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: .settingsPayEntryPeriod,
          value: PaydayText.range(
            from: draft.fixedStretch.from, through: draft.fixedStretch.through))
      }
    }
  }

  private var footer: Text {
    if isFixing { return Text(.settingsPayPaydayFixHelp) }
    if draft.replacedChanges.isEmpty { return Text(.settingsPayPaydayChangeHelp) }
    return Text(
      verbatim: String(localized: .settingsPayPaydayChangeHelp) + " "
        + String(localized: .settingsPayPaydayReplacesLater))
  }

  /// The window as it would be paid on the chosen day.
  private func paidOnNewDay(_ window: PayWindow) -> PayWindow {
    PayoutSchedule(period: draft.period, payrollDay: draft.newDay, paydayHistory: [])
      .window(containing: window.start) ?? window
  }

  private func gapPreview(_ gap: PaydayChangeDraft.PayoutGap) -> some View {
    let month = PaydayText.month(gap.month)
    let title: LocalizedStringResource =
      switch gap.kind {
      case .twoPayouts: .settingsPayPaydayTwoPayouts(month)
      case .noPayout: .settingsPayPaydayNoPayout(month)
      }
    return PaySettingsSection(title: title) {
      ForEach([gap.lastBefore, gap.firstAfter], id: \.start) { window in
        if window != gap.lastBefore { PaySettingsRowDivider() }
        Text(PaydayText.window(window))
          .font(.tidexBody)
          .foregroundStyle(Color.tidexTextPrimary)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, Spacing.md)
          .padding(.vertical, Spacing.sm)
          .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
      }
    }
    .accessibilityIdentifier("payday-editor.gap")
  }

  private var modeButton: some View {
    Button(
      String(
        localized: isFixing ? .settingsPayEditorNewChangeInstead : .settingsPayEditorFixMistake)
    ) {
      draft.mode = isFixing ? .change : .fix
    }
    .font(.tidexSubheadline)
    .foregroundStyle(Color.tidexBlueText)
    .frame(minHeight: 44)
    .padding(.horizontal, Spacing.md)
    .accessibilityIdentifier("payday-editor.fix-mistake")
  }

  @ToolbarContentBuilder
  private var toolbarContent: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button(String(localized: .commonCancel), action: onCancel)
        .disabled(isSaving)
    }
    ToolbarItem(placement: .confirmationAction) {
      Button(String(localized: .commonSave)) {
        Task { await save() }
      }
      .disabled(!draft.hasChanges || draft.exceedsHistoryLimit || isSaving)
      .fontWeight(.semibold)
    }
  }

  private func save() async {
    guard draft.hasChanges, !draft.exceedsHistoryLimit, !isSaving else { return }
    isSaving = true
    if !(await onSave(draft.result)) {
      isSaving = false
    }
  }
}

/// How the pay screen writes paydays, pay windows and their dates.
enum PaydayText {
  /// "15th" or "15.", and "last day" for the 31st, which every month clamps to its last day.
  static func day(_ day: Int) -> String {
    if day >= 31 { return String(localized: .settingsPayPaydayLastDayShort) }
    let formatter = NumberFormatter()
    formatter.locale = .appLocale
    formatter.numberStyle = .ordinal
    return formatter.string(from: day as NSNumber) ?? "\(day)"
  }

  /// "Payday 15th → 25th".
  static func change(_ change: PaydayTimeline.Change) -> String {
    String(localized: .settingsPayHistoryPaydayChange(day(change.oldDay), day(change.newDay)))
  }

  /// "15th → 25th".
  static func days(_ change: PaydayTimeline.Change) -> String {
    "\(day(change.oldDay)) \u{2192} \(day(change.newDay))"
  }

  /// "Work 1–30 November, paid 15 December 2026", with the payout moved off weekends and
  /// holidays. Full month names, because Norwegian short names end in a period.
  static func window(_ window: PayWindow) -> String {
    let start = Date.fromISODateString(window.start) ?? Date()
    let end = Date.fromISODateString(window.end) ?? start
    let work = (start..<max(start, end)).formatted(
      Date.IntervalFormatStyle(locale: .appLocale, calendar: Calendar(identifier: .gregorian))
        .day().month(.wide))
    let paid = window.adjustedPayoutDate.formatted(
      Date.FormatStyle(locale: .appLocale, calendar: Calendar(identifier: .gregorian))
        .day().month(.wide).year())
    return String(localized: .settingsPayPaydayWindow(work, paid))
  }

  /// "November 2026" for a yyyy-MM-dd date.
  static func month(_ isoDate: String) -> String {
    (Date.fromISODateString(isoDate) ?? Date()).formatted(
      Date.FormatStyle(locale: .appLocale, calendar: Calendar(identifier: .gregorian))
        .month(.wide).year())
  }

  /// Work dates from one window start through another window end. Nil ends are open.
  static func range(from start: String?, through end: String?) -> String {
    let format = { (date: String) in
      WageTimelineProcessor.formatDate(date, locale: .appLocale)
    }
    switch (start, end) {
    case (let start?, let end?): return "\(format(start)) – \(format(end))"
    case (let start?, nil): return String(localized: .settingsPayPeriodFrom(format(start)))
    case (nil, let end?): return String(localized: .settingsPayPeriodThrough(format(end)))
    case (nil, nil): return String(localized: .settingsPayPaydayAllPeriods)
    }
  }
}
