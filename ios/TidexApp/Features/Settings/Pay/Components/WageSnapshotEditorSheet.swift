import SwiftUI
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "WageSnapshotEditorSheet")

enum WageEditorRoute: Identifiable {
  case change(Set<PayChangeItem>, from: Date)
  case correct(WageSnapshot)

  var id: String {
    switch self {
    case .change(let items, let date):
      let names = PayChangeItem.allCases.filter(items.contains).map(\.accessibilityID)
      return "change-\(names.joined(separator: "+"))-\(date.toISODateString())"
    case .correct(let snapshot): return "correct-\(snapshot.id)"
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
  let userCurrency: String
  let saveError: String?
  var halfTaxMonth: HalfTaxMonthSetting?
  var shiftCount: (WageSnapshot) -> Int = { _ in 0 }
  let onSave: (PayChange) async -> Bool
  let onCancel: () -> Void

  @State private var draft: WageEditorDraft
  @State private var payout: PayoutChangeDraft
  @State private var date: Date
  @State private var selectedHalfTaxMonth: Int?
  @State private var isSaving = false

  /// The rule sheet's subject. One value drives the sheet, so it never opens with a stale rule.
  @State private var supplementSheet: SupplementSheet?

  private enum SupplementSheet: Identifiable {
    case new
    case edit(OnboardingSupplementRule)

    var id: String {
      switch self {
      case .new: "new"
      case .edit(let rule): rule.id.uuidString
      }
    }
  }

  init(
    route: WageEditorRoute,
    snapshots: [WageSnapshot],
    schedule: PayoutSchedule,
    userCurrency: String = "kr",
    saveError: String? = nil,
    halfTaxMonth: HalfTaxMonthSetting? = nil,
    shiftCount: @escaping (WageSnapshot) -> Int = { _ in 0 },
    today: Date = Date(),
    onSave: @escaping (PayChange) async -> Bool,
    onCancel: @escaping () -> Void
  ) {
    self.route = route
    self.snapshots = snapshots
    self.schedule = schedule
    self.userCurrency = userCurrency
    self.saveError = saveError
    self.halfTaxMonth = halfTaxMonth
    self.shiftCount = shiftCount
    self.onSave = onSave
    self.onCancel = onCancel

    let source: WageSnapshot?
    let initialDate: Date
    let items: Set<PayChangeItem>
    switch route {
    case .change(let changed, let from):
      items = changed
      initialDate = WageSnapshotEditorSection.newChangeDate(
        for: changed.sections, from: from, schedule: schedule)
      source = SnapshotsService.snapshotForDate(initialDate.toISODateString(), from: snapshots)
    case .correct(let snapshot):
      items = []
      source = snapshot
      initialDate = snapshot.from_date.flatMap { Date.fromISODateString($0) } ?? Date()
    }
    _draft = State(
      initialValue: WageEditorDraft(
        source: source,
        canUseTariff: WageEditorDraft.offersAgreements(
          currency: userCurrency, existing: source?.wage_level)))
    _date = State(initialValue: initialDate)
    _payout = State(
      initialValue: PayoutChangeDraft(
        schedule: schedule, today: today.toISODateString(), items: items))
    _selectedHalfTaxMonth = State(initialValue: halfTaxMonth?.month)
  }

  private var changedItems: Set<PayChangeItem>? {
    guard case .change(let items, _) = route else { return nil }
    return items
  }

  /// The sections a new change edits. Nil when correcting a saved entry, which shows them all.
  private var changedSections: Set<WageSnapshotEditorSection>? {
    changedItems?.sections
  }

  /// Only payday and pay period, which have no start date of their own.
  private var changesOnlyPayout: Bool { changedSections?.isEmpty == true }

  private var isOnAgreementRates: Bool { draft.canUseTariff && draft.usePreset }

  /// An agreement sets the supplements and overtime that go with the chosen pay grade.
  private var savedSections: Set<WageSnapshotEditorSection> {
    guard let changedSections else { return Set(WageSnapshotEditorSection.allCases) }
    guard isOnAgreementRates, changedSections.contains(.wage) else { return changedSections }
    return changedSections.union([.supplements, .overtime])
  }

  /// The supplements section edits the agreement's rules and the user's local ones together, so
  /// the local section has no screen of its own.
  private var visibleSections: [WageSnapshotEditorSection] {
    WageSnapshotEditorSection.allCases.filter { section in
      section != .localSupplements && changedSections?.contains(section) != false
    }
  }

  var body: some View {
    NavigationStack {
      editorContent
        .navigationTitle(navigationTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .sheet(item: $supplementSheet) { subject in
          supplementEditorSheet(subject)
        }
        .interactiveDismissDisabled(isSaving)
        .onChange(of: date) { _, _ in rebaseNewChange() }
    }
  }

  /// A new change starts from the entry in effect on its date. Sections the user has not
  /// touched follow that entry, so they are not saved as edits.
  private func rebaseNewChange() {
    guard changedSections != nil,
      let next = SnapshotsService.snapshotForDate(date.toISODateString(), from: snapshots)
    else { return }
    draft.rebase(onto: next)
  }

  private var navigationTitle: String {
    if let entry = entryBeingCorrected {
      return WageTimelineProcessor.title(of: entry, locale: .appLocale)
    }
    guard let items = changedItems, items.count == 1, let item = items.first else {
      return String(localized: .settingsPayChangeNewTitle)
    }
    return String(localized: item.title)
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
              .tidexContainerMargins()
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
    ToolbarItem(placement: .cancellationAction) {
      Button(String(localized: .commonCancel)) {
        onCancel()
      }
      .disabled(isSaving)
    }
    ToolbarItem(placement: .confirmationAction) {
      TidexSaveButton(isSaving: isSaving, canSave: canSave) {
        Task { await save() }
      }
    }
  }

  private func supplementEditorSheet(_ subject: SupplementSheet) -> some View {
    let editingRule: OnboardingSupplementRule? =
      if case .edit(let rule) = subject { rule } else { nil }
    return SupplementRuleEditor(
      rule: editingRule,
      currency: userCurrency,
      onSave: { rule in
        if let editingRule {
          if let index = draft.supplements.firstIndex(where: { $0.id == editingRule.id }) {
            draft.supplements[index] = rule
          }
        } else {
          // A rule added on an agreement is the user's own on top of it.
          draft.supplements.append(isOnAgreementRates ? rule.markedLocal() : rule)
        }
        supplementSheet = nil
      },
      onCancel: { supplementSheet = nil }
    )
  }

  private var entryBeingCorrected: WageSnapshot? {
    guard case .correct(let snapshot) = route else { return nil }
    return snapshot
  }

  private var hasDateConflict: Bool {
    guard let entry = entryBeingCorrected, !entry.isBaseline else { return false }
    return snapshots.contains {
      $0.id != entry.id && $0.from_date == date.toISODateString()
    }
  }

  private var canSave: Bool {
    if payout.exceedsHistoryLimit { return false }
    if changesOnlyPayout { return payout.hasChanges }
    return !hasDateConflict && draft.canSave
  }

  private var change: PayChange {
    PayChange(
      snapshot: changesOnlyPayout ? nil : (target, settings),
      payday: payout.paydayResult, payPeriod: payout.periodResult)
  }

  private var target: WageChangeTarget {
    entryBeingCorrected.map { .correcting(snapshotId: $0.id) }
      ?? .startingOn(date.toISODateString())
  }

  /// A new change keeps every unchecked section exactly as the entry in effect on its date has
  /// it. A correction can move the entry's start, except for the first entry, which has none.
  private var settings: WageSnapshotEditorInput {
    if let entry = entryBeingCorrected {
      return draft.input(fromDate: entry.isBaseline ? nil : date)
    }
    let edited = draft.input(fromDate: date)
    guard let base = SnapshotsService.snapshotForDate(date.toISODateString(), from: snapshots)
    else { return edited }
    var settings = WageSnapshotEditorInput(from: base)
    settings.fromDate = date
    for section in savedSections {
      settings.copySettings(in: section, from: edited)
    }
    return settings
  }

  private func save() async {
    guard canSave, !isSaving else { return }
    isSaving = true
    if let halfTaxMonth, selectedHalfTaxMonth != halfTaxMonth.month,
      !(await halfTaxMonth.save(selectedHalfTaxMonth))
    {
      isSaving = false
      return
    }
    if !(await onSave(change)) {
      isSaving = false
    }
  }
}

// MARK: - Sections

extension WageSnapshotEditorSheet {
  @ViewBuilder
  private var editorSections: some View {
    if !changesOnlyPayout {
      WageEditorTimingSection(date: $date, mode: timingMode)

      ForEach(visibleSections, id: \.self) { section in
        Divider()
          .tidexContainerMargins()
        sectionEditor(section)
      }
    }
    if !payout.isEmpty {
      if !changesOnlyPayout {
        Divider()
          .tidexContainerMargins()
      }
      PayoutChangeSection(draft: $payout)
        .tidexContainerMargins()
    }
  }

  private var timingMode: WageEditorTimingSection.Mode {
    guard let entry = entryBeingCorrected else {
      return .newChange(
        changedSections ?? [], firstTaxPayout: firstTaxPayout, laterTaxOverride: laterTaxOverride)
    }
    return .correction(
      .init(
        entry: entry, endDate: WageTimelineProcessor.endDate(of: entry, in: snapshots),
        shiftCount: shiftCount(entry), hasDateConflict: hasDateConflict))
  }

  @ViewBuilder
  private func sectionEditor(_ section: WageSnapshotEditorSection) -> some View {
    switch section {
    case .wage:
      WageEditorWageSection(draft: $draft, date: date, currency: userCurrency)
        .tidexContainerMargins()
    case .supplements, .localSupplements:
      supplementsSection
    case .overtime:
      OvertimeEditorSection(draft: $draft, currency: userCurrency)
    case .tax:
      TaxDeductionSection(enabled: $draft.taxEnabled, percentage: $draft.taxPercentage)
        .tidexContainerMargins()
      if halfTaxMonth != nil, draft.taxEnabled {
        halfTaxMonthGroup
      }
    case .breaks:
      BreakDeductionSection(
        enabled: $draft.breakEnabled,
        method: $draft.breakMethod,
        thresholdHours: $draft.breakThresholdHours,
        deductionMinutes: $draft.breakDeductionMinutes,
        offsetMinutes: $draft.breakOffsetMinutes
      )
      .tidexContainerMargins()
    }
  }

  private var supplementsSection: some View {
    SupplementsEditorSection(
      usePreset: isOnAgreementRates,
      presetRules: draft.resolvedSupplements.rules,
      supplements: $draft.supplements,
      currency: userCurrency,
      onAdd: { supplementSheet = .new },
      onEdit: { rule in supplementSheet = .edit(rule) }
    )
  }

  /// The half-tax month is a yearly job setting, not part of a dated entry.
  private var halfTaxMonthGroup: some View {
    PaySettingsSection(title: nil, footer: Text(.settingsPayEditorHalfTaxYearly)) {
      HalfTaxMonthPicker(selection: $selectedHalfTaxMonth)
    }
    .tidexContainerMargins()
  }

  private var laterTaxOverride: WageChangePlanner.TaxOverride? {
    guard changedSections?.contains(.tax) == true else { return nil }
    return WageChangePlanner.laterTaxOverride(
      of: settings, startingOn: date.toISODateString(), schedule: schedule, in: snapshots)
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

#Preview("Change wage and tax") {
  WageSnapshotEditorSheet(
    route: .change([.wage, .tax], from: Date()),
    snapshots: [],
    schedule: PayoutSchedule(periods: .always(.calendarMonth), payrollDay: 15, paydayHistory: []),
    onSave: { _ in true },
    onCancel: {}
  )
}
