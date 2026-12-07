import SwiftUI

/// Corrects the payday of a saved payday change for every pay period it covers.
struct PaydayCorrectionSheet: View {
  let saveError: String?
  let onSave: (PaydayTimeline) async -> Bool
  let onCancel: () -> Void

  @State private var draft: PaydayChangeDraft
  @State private var isSaving = false

  init(
    timeline: PaydayTimeline, periods: PayPeriodTimeline, today: Date = Date(),
    correcting change: PaydayTimeline.Change, saveError: String? = nil,
    onSave: @escaping (PaydayTimeline) async -> Bool, onCancel: @escaping () -> Void
  ) {
    self.saveError = saveError
    self.onSave = onSave
    self.onCancel = onCancel
    _draft = State(
      initialValue: PaydayChangeDraft(
        current: timeline, periods: periods, today: today.toISODateString(), editing: change))
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: Spacing.lg) {
          PaySettingsSection(title: nil) {
            PaySettingsSummaryRow(
              title: .settingsPayEntryPeriod,
              value: PaydayText.range(
                from: draft.fixedStretch.from, through: draft.fixedStretch.through))
          }
          PaySettingsSection(
            title: .settingsPayPaydayCorrectDay, footer: Text(.settingsPayPaydayFixHelp)
          ) {
            DayOfMonthGrid(selection: $draft.newDay, label: PaydayText.everyMonth)
          }
          ForEach(draft.payoutGaps, id: \.month) { gap in
            PayoutGapPreview(gap: gap)
          }
          if let saveError {
            PayEditorErrorBanner(message: saveError)
          }
        }
        .padding(.vertical, Spacing.md)
        .contentMargins(for: .container, edges: .horizontal)
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(String(localized: .settingsPayPaydayDetailTitle))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbarContent }
      .interactiveDismissDisabled(isSaving)
    }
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
      .disabled(!draft.hasChanges || isSaving)
      .fontWeight(.semibold)
    }
  }

  private func save() async {
    guard draft.hasChanges, !isSaving else { return }
    isSaving = true
    if !(await onSave(draft.result)) {
      isSaving = false
    }
  }
}

enum PaydayText {
  static func day(_ day: Int) -> String {
    if day >= 31 { return String(localized: .settingsPayPaydayLastDayShort) }
    let formatter = NumberFormatter()
    formatter.locale = .appLocale
    formatter.numberStyle = .ordinal
    return formatter.string(from: day as NSNumber) ?? "\(day)"
  }

  /// "12th of each month", or the last day.
  static func everyMonth(_ day: Int) -> String {
    if day >= 31 {
      return String(localized: .settingsPayPayrollDayLastDay)
    }
    let ordinal: String
    if Locale.current.isNorwegian {
      ordinal = "\(day)"
    } else {
      let suffix: String
      switch day {
      case 1, 21, 31: suffix = "st"
      case 2, 22: suffix = "nd"
      case 3, 23: suffix = "rd"
      default: suffix = "th"
      }
      ordinal = "\(day)\(suffix)"
    }
    return String(localized: .settingsPayPayrollDayFormat(ordinal))
  }

  static func change(_ change: PaydayTimeline.Change) -> String {
    String(localized: .settingsPayHistoryPaydayChange(day(change.oldDay), day(change.newDay)))
  }

  static func days(_ change: PaydayTimeline.Change) -> String {
    "\(day(change.oldDay)) \u{2192} \(day(change.newDay))"
  }

  /// "1–30 November", with the year when it isn't this year. Full month names, because
  /// Norwegian short names end in a period.
  static func work(_ window: PayWindow, now: Date = Date()) -> String {
    let start = Date.fromISODateString(window.start) ?? now
    let end = Date.fromISODateString(window.end) ?? start
    let calendar = Calendar(identifier: .gregorian)
    var style = Date.IntervalFormatStyle(locale: .appLocale, calendar: calendar).day().month(.wide)
    if calendar.component(.year, from: end) != calendar.component(.year, from: now) {
      style = style.year()
    }
    return (start..<max(start, end)).formatted(style)
  }

  /// The day the window is paid, moved before weekends and holidays.
  static func date(_ window: PayWindow) -> String {
    date(window.adjustedPayoutDate)
  }

  /// "11 December", with the year when it isn't this year.
  static func date(_ date: Date, now: Date = Date()) -> String {
    let calendar = Calendar(identifier: .gregorian)
    let style = Date.FormatStyle(locale: .appLocale, calendar: calendar).day().month(.wide)
    guard calendar.component(.year, from: date) != calendar.component(.year, from: now) else {
      return date.formatted(style)
    }
    return date.formatted(style.year())
  }

  static func month(_ isoDate: String) -> String {
    (Date.fromISODateString(isoDate) ?? Date()).formatted(
      Date.FormatStyle(locale: .appLocale, calendar: Calendar(identifier: .gregorian))
        .month(.wide).year())
  }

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
