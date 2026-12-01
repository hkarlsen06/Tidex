import SwiftUI
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "WageSnapshotEditorSheet")

enum WageEditorRoute: Identifiable {
  case change(WageSnapshotEditorSection, from: Date)
  /// Fixes one section of the entry in effect on a date, without moving it.
  case fix(WageSnapshotEditorSection, on: Date)
  case correct(WageSnapshot)

  var id: String {
    switch self {
    case .change(let section, let date): "change-\(section)-\(date.toISODateString())"
    case .fix(let section, let date): "fix-\(section)-\(date.toISODateString())"
    case .correct(let snapshot): "correct-\(snapshot.id)"
    }
  }

  /// A Current pay row starts a new change from today, unless the card shows another date
  /// whose entry is not the one the row shows for today. Then it fixes the entry the row
  /// shows, so looking back never back-dates a change.
  static func currentPayRow(
    _ section: WageSnapshotEditorSection, shown: PaySettingsContext, today: PaySettingsContext
  ) -> WageEditorRoute {
    let todayDate = Date.fromISODateString(today.workDate) ?? Date()
    guard shown.entry(for: section)?.id != today.entry(for: section)?.id,
      let shownOn = Date.fromISODateString(shown.entryDate(for: section))
    else {
      return .change(section, from: todayDate)
    }
    return .fix(section, on: shownOn)
  }
}

enum WageEditorTiming: Equatable {
  case newChange(WageSnapshotEditorSection)
  case fixingMistake(WageSnapshotEditorSection)
  case correctingEntry

  var section: WageSnapshotEditorSection? {
    switch self {
    case .newChange(let section), .fixingMistake(let section): section
    case .correctingEntry: nil
    }
  }
}

struct HalfTaxMonthSetting {
  let month: Int?
  let save: (Int?) async -> Bool
}

struct WageSnapshotEditorSheet: View {
  let route: WageEditorRoute
  let snapshots: [WageSnapshot]
  let schedule: PayoutSchedule
  let today: Date
  let userCurrency: String
  let saveError: String?
  var halfTaxMonth: HalfTaxMonthSetting?
  var shiftCount: (WageSnapshot) -> Int = { _ in 0 }
  let onSave: (WageChangeTarget, WageSnapshotEditorInput) async -> Bool
  let onCancel: () -> Void

  @State private var draft: WageEditorDraft
  @State private var date: Date
  @State private var timing: WageEditorTiming
  @State private var selectedHalfTaxMonth: Int?
  @State private var isSaving = false

  @State private var showingSupplementEditor = false
  @State private var editingSupplementRule: OnboardingSupplementRule?

  init(
    route: WageEditorRoute,
    snapshots: [WageSnapshot],
    schedule: PayoutSchedule,
    today: Date = Date(),
    userCurrency: String = "kr",
    saveError: String? = nil,
    halfTaxMonth: HalfTaxMonthSetting? = nil,
    shiftCount: @escaping (WageSnapshot) -> Int = { _ in 0 },
    onSave: @escaping (WageChangeTarget, WageSnapshotEditorInput) async -> Bool,
    onCancel: @escaping () -> Void
  ) {
    self.route = route
    self.snapshots = snapshots
    self.schedule = schedule
    self.today = today
    self.userCurrency = userCurrency
    self.saveError = saveError
    self.halfTaxMonth = halfTaxMonth
    self.shiftCount = shiftCount
    self.onSave = onSave
    self.onCancel = onCancel

    let source: WageSnapshot?
    let initialDate: Date
    switch route {
    case .change(let section, let from):
      initialDate = section.newChangeDate(from: from, schedule: schedule)
      source = SnapshotsService.snapshotForDate(initialDate.toISODateString(), from: snapshots)
      _timing = State(initialValue: .newChange(section))
    case .fix(let section, let on):
      source = SnapshotsService.snapshotForDate(on.toISODateString(), from: snapshots)
      // A fix ignores this date; it is where "New change instead" starts.
      initialDate = section.newChangeDate(from: today, schedule: schedule)
      _timing = State(initialValue: .fixingMistake(section))
    case .correct(let snapshot):
      source = snapshot
      initialDate = snapshot.from_date.flatMap { Date.fromISODateString($0) } ?? Date()
      _timing = State(initialValue: .correctingEntry)
    }
    _draft = State(
      initialValue: WageEditorDraft(
        source: source,
        canUseTariff: WageEditorDraft.offersAgreements(
          currency: userCurrency, existing: source?.wage_level)))
    _date = State(initialValue: initialDate)
    _selectedHalfTaxMonth = State(initialValue: halfTaxMonth?.month)
  }

  private var visibleSections: [WageSnapshotEditorSection] {
    timing.section.map { [$0] } ?? WageSnapshotEditorSection.allCases
  }

  var body: some View {
    NavigationStack {
      editorContent
        .navigationTitle(navigationTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .sheet(isPresented: $showingSupplementEditor) {
          supplementEditorSheet
        }
        .interactiveDismissDisabled(isSaving)
        .onChange(of: date) { _, _ in rebaseNewChange() }
        .onChange(of: timing) { _, _ in rebaseNewChange() }
        .onChange(of: draft.overtimeEnabled) { _, enabled in
          if enabled, draft.overtimeRules.isEmpty {
            draft.overtimeThresholdHours = OvertimeConfig.defaultWeeklyThresholdHours
            draft.overtimeRules = OvertimeConfig.seededDefaults.rules.map { OvertimeRuleDraft($0) }
          }
        }
    }
  }

  /// A new change starts from the entry in effect on its date. Sections the user has not
  /// touched follow that entry, so they are not saved as edits.
  private func rebaseNewChange() {
    guard case .newChange = timing,
      let next = SnapshotsService.snapshotForDate(date.toISODateString(), from: snapshots)
    else { return }
    draft.rebase(onto: next)
  }

  /// Tariff supplements are set by the hourly wage choice, so there is nothing to save here.
  private var showsTariffSupplementsOnly: Bool {
    visibleSections == [.supplements] && draft.canUseTariff && draft.usePreset
  }

  private var navigationTitle: String {
    switch timing.section {
    case .wage: String(localized: .settingsPayReviewHourlyWage)
    case .supplements: String(localized: .settingsPayEditorSupplementsTitle)
    case .overtime: String(localized: .settingsPayEditorOvertimeTitle)
    case .tax: String(localized: .settingsPayEditorTaxTitle)
    case .breaks: String(localized: .settingsPayEditorBreakTitle)
    case nil: String(localized: .settingsPayEditorCorrectTitle)
    }
  }

  private var editorContent: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      ScrollView {
        VStack(spacing: Spacing.lg) {
          editorSections

          if let saveError {
            PayEditorErrorBanner(message: saveError)
              .padding(.horizontal)
          }
        }
        .padding(.vertical, Spacing.lg)
        .adaptiveContentWidth()
      }
      .scrollDismissesKeyboard(.interactively)
    }
  }

  @ToolbarContentBuilder
  private var toolbarContent: some ToolbarContent {
    if showsTariffSupplementsOnly {
      ToolbarItem(placement: .confirmationAction) {
        Button(String(localized: .commonDone), action: onCancel)
      }
    } else {
      ToolbarItem(placement: .cancellationAction) {
        Button(String(localized: .commonCancel)) {
          onCancel()
        }
        .disabled(isSaving)
      }
      ToolbarItem(placement: .confirmationAction) {
        Button(String(localized: .commonSave)) {
          Task { await save() }
        }
        .disabled(!canSave || isSaving)
        .fontWeight(.semibold)
      }
    }
  }

  private var supplementEditorSheet: some View {
    SupplementRuleEditor(
      rule: editingSupplementRule,
      currency: userCurrency,
      onSave: { rule in
        if let editingRule = editingSupplementRule {
          if let index = draft.supplements.firstIndex(where: { $0.id == editingRule.id }) {
            draft.supplements[index] = rule
          }
        } else {
          draft.supplements.append(rule)
        }
        showingSupplementEditor = false
        editingSupplementRule = nil
      },
      onCancel: {
        showingSupplementEditor = false
        editingSupplementRule = nil
      }
    )
  }

  private var entryBeingCorrected: WageSnapshot? {
    switch route {
    case .change, .fix: draft.source
    case .correct(let snapshot): snapshot
    }
  }

  private var correctedEntry: WageEditorTimingSection.CorrectedEntry? {
    guard let entry = entryBeingCorrected else { return nil }
    return .init(
      isBaseline: entry.isBaseline,
      range: WageTimelineProcessor.dateRange(of: entry, in: snapshots, locale: .appLocale),
      shiftCount: shiftCount(entry))
  }

  private var hasDateConflict: Bool {
    guard case .correct(let snapshot) = route, !snapshot.isBaseline else { return false }
    return snapshots.contains {
      $0.id != snapshot.id && $0.from_date == date.toISODateString()
    }
  }

  private var canSave: Bool {
    !hasDateConflict && draft.canSave
  }

  private var target: WageChangeTarget? {
    if case .newChange = timing {
      return .startingOn(date.toISODateString())
    }
    return entryBeingCorrected.map { .correcting(snapshotId: $0.id) }
  }

  /// Only a whole-entry correction can move the entry's start date.
  private var settingsDate: Date? {
    guard let entry = entryBeingCorrected else { return date }
    switch timing {
    case .newChange: return date
    case _ where entry.isBaseline: return nil
    case .fixingMistake: return entry.from_date.flatMap { Date.fromISODateString($0) }
    case .correctingEntry: return date
    }
  }

  private func save() async {
    guard canSave, !isSaving, let target else { return }
    isSaving = true
    if let halfTaxMonth, selectedHalfTaxMonth != halfTaxMonth.month,
      !(await halfTaxMonth.save(selectedHalfTaxMonth))
    {
      isSaving = false
      return
    }
    if !(await onSave(target, draft.input(fromDate: settingsDate))) {
      isSaving = false
    }
  }
}

// MARK: - Sections

extension WageSnapshotEditorSheet {
  @ViewBuilder
  private var editorSections: some View {
    if showsTariffSupplementsOnly {
      supplementsSection
      Text(.settingsPayEditorTariffSupplementsFollowWage)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal)
    } else {
      WageEditorTimingSection(
        timing: $timing,
        date: $date,
        correctedEntry: correctedEntry,
        hasDateConflict: hasDateConflict,
        firstTaxPayout: firstTaxPayout,
        laterTaxOverride: laterTaxOverride
      )

      ForEach(visibleSections, id: \.self) { section in
        Divider()
          .padding(.horizontal)
        sectionEditor(section)
      }
    }
  }

  @ViewBuilder
  private func sectionEditor(_ section: WageSnapshotEditorSection) -> some View {
    switch section {
    case .wage:
      WageEditorWageSection(draft: $draft, date: tariffDate, currency: userCurrency)
        .padding(.horizontal)
    case .supplements:
      supplementsSection
    case .overtime:
      OvertimeEditorSection(
        enabled: $draft.overtimeEnabled,
        thresholdHours: $draft.overtimeThresholdHours,
        rules: $draft.overtimeRules
      )
    case .tax:
      TaxDeductionSection(enabled: $draft.taxEnabled, percentage: $draft.taxPercentage)
        .padding(.horizontal)
      if halfTaxMonth != nil, draft.taxEnabled {
        halfTaxMonthGroup
      }
    case .breaks:
      BreakDeductionSection(
        enabled: $draft.breakEnabled,
        method: $draft.breakMethod,
        thresholdHours: $draft.breakThresholdHours,
        deductionMinutes: $draft.breakDeductionMinutes
      )
      .padding(.horizontal)
    }
  }

  private var supplementsSection: some View {
    SupplementsEditorSection(
      usePreset: draft.usePreset,
      presetRules: draft.resolvedSupplements.rules,
      supplements: $draft.supplements,
      currency: userCurrency,
      onAdd: {
        editingSupplementRule = nil
        showingSupplementEditor = true
      },
      onEdit: { rule in
        editingSupplementRule = rule
        showingSupplementEditor = true
      }
    )
  }

  /// The half-tax month is a yearly job setting, not part of a dated entry.
  private var halfTaxMonthGroup: some View {
    PaySettingsSection(title: nil, footer: Text(.settingsPayEditorHalfTaxYearly)) {
      PaySettingsPickerRow(
        title: .settingsPayGlobalHalfTaxMonth, selection: $selectedHalfTaxMonth
      ) {
        HalfTaxMonthOptions()
      }
      .accessibilityIdentifier("pay-settings.half-tax-month")
    }
    .padding(.horizontal)
  }

  /// A fix keeps the entry where it is, so its tariff rates are the ones in force when it starts.
  private var tariffDate: Date {
    guard case .fixingMistake = timing else { return date }
    let fixedOn = if case .fix(_, let on) = route { on } else { date }
    return entryBeingCorrected?.from_date.flatMap { Date.fromISODateString($0) } ?? fixedOn
  }

  private var laterTaxOverride: WageChangePlanner.TaxOverride? {
    guard timing == .newChange(.tax) else { return nil }
    return WageChangePlanner.laterTaxOverride(
      of: draft.input(fromDate: date), startingOn: date.toISODateString(), schedule: schedule,
      in: snapshots)
  }

  /// Tax follows the payday, so a tax change first affects the first payout on or after its date.
  private var firstTaxPayout: Date {
    schedule.firstWindow(paidOnOrAfter: date.toISODateString())?.adjustedPayoutDate ?? date
  }
}

struct PayEditorErrorBanner: View {
  let message: String

  var body: some View {
    HStack(spacing: Spacing.xs) {
      Image(systemName: "exclamationmark.triangle.fill")
        .foregroundStyle(Color.tidexError)
        .accessibilityHidden(true)

      Text(message)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexError)

      Spacer()
    }
    .padding(Spacing.sm)
    .background(Color.tidexError.opacity(0.1))
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
    .announcesToVoiceOver(message)
  }
}

// MARK: - OnboardingSupplementRule Extension

extension OnboardingSupplementRule {
  /// Create from a SupplementRule
  init(from rule: SupplementRule) {
    let convertedDays = Set(rule.days.map { $0 == 0 ? 7 : $0 })

    self.id = UUID()
    self.days = convertedDays
    self.fromTime = rule.from
    self.toTime = rule.to
    self.type = rule.rate != nil ? .fixed : .percent
    self.value = rule.rate ?? rule.percent ?? 0
    self.sourceRule = rule
  }
}

// MARK: - Preview

#Preview("Change tax") {
  WageSnapshotEditorSheet(
    route: .change(.tax, from: Date()),
    snapshots: [],
    schedule: PayoutSchedule(period: .calendarMonth, payrollDay: 15, paydayHistory: []),
    onSave: { _, _ in true },
    onCancel: {}
  )
}
