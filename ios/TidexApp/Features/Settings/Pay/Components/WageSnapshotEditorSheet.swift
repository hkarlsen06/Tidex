import SwiftUI
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "WageSnapshotEditorSheet")

/// What the pay editor opens for.
enum WageEditorRoute: Identifiable {
  /// New pay terms for one section from a date. The user can switch to fixing the entry in
  /// effect on that date instead.
  case change(WageSnapshotEditorSection, from: Date)
  /// Corrects every section of one saved entry in place.
  case correct(WageSnapshot)

  var id: String {
    switch self {
    case .change(let section, let date): "change-\(section)-\(date.toISODateString())"
    case .correct(let snapshot): "correct-\(snapshot.id)"
    }
  }
}

/// The job's half-tax month, edited next to the tax percentage and saved on the job.
struct HalfTaxMonthSetting {
  let month: Int?
  let save: (Int?) async -> Void
}

/// Edits one section of pay as a new dated change, or corrects a saved entry in place.
struct WageSnapshotEditorSheet: View {
  let route: WageEditorRoute
  let snapshots: [WageSnapshot]
  let userCurrency: String
  let saveError: String?
  var halfTaxMonth: HalfTaxMonthSetting?
  var shiftCount: (WageSnapshot) -> Int = { _ in 0 }
  let onSave: (WageChangeTarget, WageSnapshotEditorInput) async -> Bool
  let onCancel: () -> Void

  @State private var draft: WageEditorDraft
  @State private var date: Date
  @State private var isFixingMistake = false
  @State private var selectedHalfTaxMonth: Int?
  @State private var isSaving = false

  @State private var showingSupplementEditor = false
  @State private var editingSupplementRule: OnboardingSupplementRule?

  init(
    route: WageEditorRoute,
    snapshots: [WageSnapshot],
    userCurrency: String = "kr",
    saveError: String? = nil,
    halfTaxMonth: HalfTaxMonthSetting? = nil,
    shiftCount: @escaping (WageSnapshot) -> Int = { _ in 0 },
    onSave: @escaping (WageChangeTarget, WageSnapshotEditorInput) async -> Bool,
    onCancel: @escaping () -> Void
  ) {
    self.route = route
    self.snapshots = snapshots
    self.userCurrency = userCurrency
    self.saveError = saveError
    self.halfTaxMonth = halfTaxMonth
    self.shiftCount = shiftCount
    self.onSave = onSave
    self.onCancel = onCancel

    let source: WageSnapshot?
    let initialDate: Date
    switch route {
    case .change(_, let from):
      source = SnapshotsService.snapshotForDate(from.toISODateString(), from: snapshots)
      initialDate = from
    case .correct(let snapshot):
      source = snapshot
      initialDate = snapshot.from_date.flatMap { Date.fromISODateString($0) } ?? Date()
    }
    _draft = State(
      initialValue: WageEditorDraft(source: source, canUseTariff: userCurrency == "kr"))
    _date = State(initialValue: initialDate)
    _selectedHalfTaxMonth = State(initialValue: halfTaxMonth?.month)
  }

  private var visibleSections: [WageSnapshotEditorSection] {
    switch route {
    case .change(let section, _): [section]
    case .correct: WageSnapshotEditorSection.allCases
    }
  }

  private var changedSection: WageSnapshotEditorSection? {
    if case .change(let section, _) = route { return section }
    return nil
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
        .onChange(of: date) { _, newDate in
          guard changedSection != nil,
            let next = SnapshotsService.snapshotForDate(newDate.toISODateString(), from: snapshots)
          else { return }
          draft.rebase(onto: next)
        }
        .onChange(of: draft.overtimeEnabled) { _, enabled in
          if enabled, draft.overtimeRules.isEmpty {
            draft.overtimeThresholdHours = OvertimeConfig.defaultWeeklyThresholdHours
            draft.overtimeRules = OvertimeConfig.seededDefaults.rules.map { OvertimeRuleDraft($0) }
          }
        }
    }
  }

  private var navigationTitle: String {
    switch changedSection {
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
          WageEditorTimingSection(
            changedSection: changedSection,
            date: $date,
            isFixingMistake: $isFixingMistake,
            correctedEntry: correctedEntry,
            hasDateConflict: hasDateConflict
          )

          ForEach(visibleSections, id: \.self) { section in
            Divider()
              .padding(.horizontal)
            sectionEditor(section)
          }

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

  @ViewBuilder
  private func sectionEditor(_ section: WageSnapshotEditorSection) -> some View {
    switch section {
    case .wage:
      WageEditorWageSection(draft: $draft, date: date, currency: userCurrency)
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
      TaxDeductionSection(
        enabled: $draft.taxEnabled,
        percentage: $draft.taxPercentage,
        halfTaxMonth: halfTaxMonth == nil ? nil : $selectedHalfTaxMonth
      )
      .padding(.horizontal)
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

  @ToolbarContentBuilder
  private var toolbarContent: some ToolbarContent {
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

  // MARK: - Save

  /// The saved entry a fix or correction rewrites.
  private var entryBeingCorrected: WageSnapshot? {
    switch route {
    case .change: draft.source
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
    if changedSection != nil, !isFixingMistake {
      return .startingOn(date.toISODateString())
    }
    return entryBeingCorrected.map { .correcting(snapshotId: $0.id) }
  }

  /// A fix from the change editor never moves the entry. A correction from the entry detail
  /// may move a dated entry's start.
  private var settingsDate: Date? {
    guard let entry = entryBeingCorrected, isFixingMistake || changedSection == nil else {
      return date
    }
    if entry.isBaseline { return nil }
    return changedSection == nil ? date : entry.from_date.flatMap { Date.fromISODateString($0) }
  }

  private func save() async {
    guard canSave, !isSaving, let target else { return }
    isSaving = true
    if let halfTaxMonth, selectedHalfTaxMonth != halfTaxMonth.month {
      await halfTaxMonth.save(selectedHalfTaxMonth)
    }
    if !(await onSave(target, draft.input(fromDate: settingsDate))) {
      isSaving = false
    }
  }
}

private struct PayEditorErrorBanner: View {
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
    // SupplementRule uses 0 for Sunday in older data. OnboardingSupplementRule uses 1-7 (Monday-Sunday).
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
    onSave: { _, _ in true },
    onCancel: {}
  )
}
