import SwiftUI
import UIKit

// MARK: - Applicable Supplements Helpers

/// Helper functions for filtering applicable supplements by time window
/// Ported from lib/payroll/applicable-supplements.ts
enum ApplicableSupplements {
  /// Get ALL supplement rules for a specific weekday (not filtered by time)
  /// Used to save non-visible rules alongside user edits
  static func getAllWeekdaySupplements(
    weekday: Int,
    rules: [SupplementRule]
  ) -> [CustomSupplementRuleWithId] {
    rules
      .filter { $0.days.contains(weekday) }
      .map { rule in
        CustomSupplementRuleWithId(
          from: rule.from,
          to: rule.to,
          rate: rule.rate,
          percent: rule.percent,
          isCustom: false
        )
      }
  }

  /// Get applicable supplement rules for a shift's time window
  ///
  /// Returns rules that overlap with the shift's time window.
  /// For cross-midnight shifts, this also checks rules for the next day.
  ///
  /// - Parameters:
  ///   - startTime: Shift start time (HH:MM)
  ///   - endTime: Shift end time (HH:MM)
  ///   - weekday: Weekday number (1-7, Mon-Sun) of the shift start date
  ///   - rules: Predefined supplement rules from snapshot
  /// - Returns: Rules that apply to this shift
  static func getApplicableSupplements(
    startTime: String,
    endTime: String,
    weekday: Int,
    rules: [SupplementRule],
    shiftDate: String? = nil
  ) -> [CustomSupplementRuleWithId] {
    guard let (start, end) = WagePeriodBuilder.shiftMinutes(startTime: startTime, endTime: endTime)
    else {
      return []
    }
    // Clip weekday-specific rules to this occurrence before removing their weekday metadata.
    // Otherwise saving a Sunday all-day rule would also apply it to Saturday evening.
    let applicable = WagePeriodBuilder.ruleWindows(
      weekday: weekday, rules: rules, shiftDate: shiftDate, shiftStartTime: startTime
    )
    .filter { $0.to > start && $0.from < end }
    .map { window in
      CustomSupplementRuleWithId(
        from: clockTime(max(start, window.from), isEnd: false),
        to: clockTime(min(end, window.to), isEnd: true),
        rate: window.rule.rate,
        percent: window.rule.percent,
        // A shift's own rules never carry `origin`, because the server treats a shift that has it
        // as needing the newest app. A local job rule becomes the user's own rule.
        isCustom: window.rule.isLocal,
        isLocal: window.rule.isLocal,
        sourceRule: SupplementRule(
          days: Array(1...7), from: window.rule.from, to: window.rule.to,
          stackingGroup: window.rule.stackingGroup, shiftStartBefore: window.rule.shiftStartBefore,
          minimumRate: window.rule.minimumRate,
          percentageBaseRate: window.rule.percentageBaseRate)
      )
    }
    var seen: [CustomSupplementRule] = []
    return applicable.filter { rule in
      let stored = rule.toCustomSupplementRule()
      guard !seen.contains(stored) else { return false }
      seen.append(stored)
      return true
    }
  }

  private static func clockTime(_ minutes: Int, isEnd: Bool) -> String {
    let normalized = (minutes % 1_440 + 1_440) % 1_440
    if isEnd, normalized == 0 { return "24:00" }
    return String(format: "%02d:%02d", normalized / 60, normalized % 60)
  }

  /// Shift-specific clock windows can overlap before or after midnight.
  static func filterToApplicable(
    rules: [CustomSupplementRuleWithId],
    startTime: String,
    endTime: String
  ) -> [CustomSupplementRuleWithId] {
    guard let (start, end) = WagePeriodBuilder.shiftMinutes(startTime: startTime, endTime: endTime)
    else {
      return []
    }
    return rules.filter { rule in
      WagePeriodBuilder.ruleWindows(
        weekday: 1,
        rules: [
          SupplementRule(
            days: Array(1...7), from: rule.from, to: rule.to,
            rate: rule.rate, percent: rule.percent)
        ]
      ).contains { $0.to > start && $0.from < end }
    }
  }

  /// Filter rules to those that do NOT overlap with shift time
  static func filterToNonApplicable(
    rules: [CustomSupplementRuleWithId],
    startTime: String,
    endTime: String
  ) -> [CustomSupplementRuleWithId] {
    let applicable = filterToApplicable(rules: rules, startTime: startTime, endTime: endTime)
    let applicableIds = Set(applicable.map(\.id))  // swiftlint:disable:this explicit_type_interface
    return rules.filter { !applicableIds.contains($0.id) }
  }
}

// MARK: - Rule Editor Presentation

/// Which rule editor the shift supplements editor shows. One value drives `.sheet(item:)`, so the
/// sheet is always built from the rule it was opened for.
private enum RuleEditorPresentation: Identifiable {
  case add(prefill: CustomSupplementRuleWithId?)
  case edit(CustomSupplementRuleWithId)

  var id: String {
    switch self {
    case .add(let prefill):
      return "add-\(prefill?.id ?? "blank")"

    case .edit(let rule):
      return "edit-\(rule.id)"
    }
  }

  var editing: CustomSupplementRuleWithId? {
    if case .edit(let rule) = self { return rule }
    return nil
  }

  var prefill: CustomSupplementRuleWithId? {
    if case .add(let prefill) = self { return prefill }
    return nil
  }
}

// MARK: - Custom Supplements Editor Sheet

/// Full-screen sheet for editing custom supplements on a shift
struct CustomSupplementsEditorSheet: View {  // swiftlint:disable:this explicit_acl explicit_top_level_acl line_length type_body_length
  /// The shift being edited
  let shift: ShiftWithComputations
  /// The shift as saved, when its times are being edited. The holiday card moves the supplement
  /// it added for those times.
  var savedShift: ShiftRow?
  /// User's currency for formatting
  let currency: String
  /// The wage snapshot the payroll engine picked for this shift
  let wageSnapshot: WageSnapshot?
  /// Callback when supplements are saved
  let onSave: (CustomSupplementsData?) -> Void
  /// Callback when editing is cancelled
  let onCancel: () -> Void

  @Environment(\.dismiss) private var dismiss
  @ScaledMetric(relativeTo: .largeTitle) private var emptyIconSize: CGFloat = 40

  /// Current list of supplement rules (with IDs for list management)
  @State private var rules: [CustomSupplementRuleWithId] = []

  /// Rules that don't overlap with the current shift time window
  /// These are preserved on save to handle future shift expansion
  @State private var nonApplicableRules: [CustomSupplementRuleWithId] = []

  /// Whether the shift originally had custom supplements
  @State private var hadCustomSupplements: Bool = false

  /// The rule editor on screen, if any
  @State private var ruleEditor: RuleEditorPresentation?

  /// Whether the user has explicitly modified rules (added, edited, or deleted)
  @State private var userHasModifiedRules: Bool = false
  /// Going back to the job's supplements is a change to save, also when none of them cover the shift.
  @State private var hasResetToStandard: Bool = false

  /// Whether delete confirmation is showing
  @State private var ruleToDelete: CustomSupplementRuleWithId?

  /// Haptic feedback
  private let impactHaptic = UIImpactFeedbackGenerator(style: .medium)

  /// The job's supplement rules from the snapshot, before any weekday filtering
  private var tariffRules: [SupplementRule] { wageSnapshot?.effectiveSupplements ?? [] }

  /// Whether the shift's job follows a collective agreement. Agreement rules have named groups, so
  /// a rule the user adds always sits on top of them.
  private var isAgreementShift: Bool { wageSnapshot?.tariff_type_id != nil }

  /// The holiday supplement to offer, until the shift has it.
  private var holidaySuggestion: HolidaySupplementSuggestion? {
    guard !isAgreementShift,
      let suggestion = HolidaySupplementSuggestion(
        shiftDate: shift.shiftDate, startTime: shift.startTime, endTime: shift.endTime),
      !suggestion.isAccepted(in: rules)
    else { return nil }
    return suggestion
  }

  /// Get the weekday (1-7, Mon-Sun) from shift date
  private var shiftWeekday: Int {
    guard let date = Date.fromISODateString(shift.shiftDate) else { return 1 }
    let calendar = Calendar.gregorianCurrent
    // Calendar weekday is 1=Sunday, 2=Monday, etc.
    // We need 1=Monday, 7=Sunday
    let calendarWeekday = calendar.component(.weekday, from: date)
    return calendarWeekday == 1 ? 7 : calendarWeekday - 1
  }

  /// Whether any changes have been made
  private var hasChanges: Bool {
    // If we had custom supplements, always allow save (might be clearing or modifying)
    if hadCustomSupplements { return true }

    // If user explicitly modified rules (added, edited, or deleted), allow save
    if userHasModifiedRules || hasResetToStandard { return true }

    // Otherwise, only if we have non-empty rules (tariff loaded, not yet modified)
    return !rules.isEmpty
  }

  var body: some View {
    NavigationStack {
      scrollContent
        .background(Color.tidexBackground)
        .navigationTitle(String(localized: .supplementsEditTitle))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .sheet(item: $ruleEditor) { ruleEditorSheet($0) }
        .alert(
          String(localized: .supplementsDeleteRuleTitle),
          isPresented: .init(
            get: { ruleToDelete != nil },
            set: { if !$0 { ruleToDelete = nil } }
          )
        ) {
          Button(String(localized: .commonCancel), role: .cancel) {
            ruleToDelete = nil
          }
          Button(String(localized: .supplementsDeleteRule), role: .destructive) {
            if let rule = ruleToDelete {
              deleteRule(rule)
            }
            ruleToDelete = nil
          }
        } message: {
          Text(.supplementsDeleteRuleMessage)
        }
        .onAppear {
          initializeRules()
        }
    }
  }

  private var scrollContent: some View {
    ScrollView {
      VStack(spacing: Spacing.mlg) {
        // Info header
        infoHeader

        if let holidaySuggestion {
          holidayCard(holidaySuggestion)
        }

        // Rules list
        if rules.isEmpty {
          emptyState
        } else {
          rulesList
        }

        // Add rule button
        addRuleButton

        // Reset to standard button (only if originally had custom supplements)
        if hadCustomSupplements {
          resetButton
        }
      }
      .padding(.vertical, Spacing.mlg)
      .tidexContainerMargins()
    }
    .scrollBounceBehavior(.basedOnSize)
  }

  @ToolbarContentBuilder
  private var toolbarContent: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button(String(localized: .commonCancel), action: onCancel)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    ToolbarItem(placement: .confirmationAction) {
      TidexSaveButton(isSaving: false, canSave: hasChanges, action: saveChanges)
    }
  }

  private func ruleEditorSheet(_ presentation: RuleEditorPresentation) -> some View {
    SupplementRuleEditorSheet(
      rule: presentation.editing,
      prefill: presentation.prefill,
      forcesAddOn: isAgreementShift,
      currency: currency,
      onSave: { updatedRule in
        handleRuleSaved(updatedRule)
        ruleEditor = nil
      },
      onCancel: {
        ruleEditor = nil
      }
    )
  }

  // MARK: - Initialization

  private func initializeRules() {
    // Check if shift has existing custom supplements (including explicitly empty rules)
    if let customSupplements = shift.shift.custom_supplements {
      // Load existing custom supplements
      hadCustomSupplements = true

      // Convert to rules with IDs
      let allCustomRules = customSupplements.rules.map { rule in
        CustomSupplementRuleWithId(from: rule)
      }

      // Filter to applicable and non-applicable
      rules = ApplicableSupplements.filterToApplicable(
        rules: allCustomRules,
        startTime: shift.startTime,
        endTime: shift.endTime
      )
      nonApplicableRules = ApplicableSupplements.filterToNonApplicable(
        rules: allCustomRules,
        startTime: shift.startTime,
        endTime: shift.endTime
      )
    } else {
      // No custom supplements - load applicable tariff rules
      hadCustomSupplements = false
      rules = ApplicableSupplements.getApplicableSupplements(
        startTime: shift.startTime,
        endTime: shift.endTime,
        weekday: shiftWeekday,
        rules: tariffRules,
        shiftDate: shift.shiftDate
      )
      nonApplicableRules = []
    }
  }

  // MARK: - Views

  @ViewBuilder
  private var infoHeader: some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: "info.circle")
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityHidden(true)

      Text(.supplementsEditorHint)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)

      Spacer()
    }
    .padding(Spacing.sm)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.lg)
        .fill(Color.tidexBlue.opacity(0.08))
    )
  }

  @ViewBuilder
  private var emptyState: some View {
    VStack(spacing: Spacing.sm) {
      Image(systemName: "plus.circle.dashed")
        .font(.system(size: emptyIconSize))
        .foregroundStyle(Color.tidexTextMuted)
        .accessibilityHidden(true)

      Text(.supplementsNoRules)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      Text(.supplementsNoRulesHint)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextMuted)
        .multilineTextAlignment(.center)
    }
    .padding(.vertical, Spacing.xxl)
  }

  @ViewBuilder
  private var rulesList: some View {
    VStack(spacing: Spacing.sm) {
      ForEach(rules) { rule in
        ShiftSupplementRuleCard(
          rule: rule,
          currency: currency,
          isAgreementShift: isAgreementShift,
          onEdit: {
            impactHaptic.impactOccurred()
            ruleEditor = .edit(rule)
          },
          onDelete: {
            impactHaptic.impactOccurred()
            ruleToDelete = rule
          }
        )
      }
    }
  }

  private func holidayCard(_ suggestion: HolidaySupplementSuggestion) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.supplementsHolidayTitle(suggestion.holidayName))
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextPrimary)

      Button {
        impactHaptic.impactOccurred()
        let savedWindow = savedShift.flatMap {
          HolidaySupplementSuggestion.holidayWindow(
            shiftDate: $0.shift_date, startTime: $0.start_time, endTime: $0.end_time)
        }
        if let earlier = suggestion.earlierRule(in: rules, savedWindow: savedWindow) {
          ruleEditor = .edit(earlier)
        } else {
          ruleEditor = .add(prefill: suggestion.draftRule())
        }
      } label: {
        Text(.supplementsHolidayAdd)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexBlueText)
          .tidexActionLabel()
          .background(Color.tidexBlue.opacity(0.08), in: Capsule())
      }
      .buttonStyle(TidexPressStyle())
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Color.tidexSurfacePrimary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
  }

  @ViewBuilder
  private var addRuleButton: some View {
    Button {
      impactHaptic.impactOccurred()
      ruleEditor = .add(prefill: nil)
    } label: {
      HStack(spacing: Spacing.xs) {
        Image(systemName: "plus.circle.fill")
          .font(.tidexBody)
          .foregroundStyle(Color.tidexBlueText)
          .accessibilityHidden(true)
        Text(.supplementsAddRule)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexBlueText)
      }
      .tidexActionLabel()
      .background(Color.tidexBlue.opacity(0.08), in: Capsule())
    }
    .buttonStyle(TidexPressStyle())
  }

  @ViewBuilder
  private var resetButton: some View {
    Button {
      impactHaptic.impactOccurred()
      resetToStandard()
    } label: {
      HStack(spacing: Spacing.xs) {
        Image(systemName: "arrow.counterclockwise")
          .font(.tidexSubheadline)
          .accessibilityHidden(true)
        Text(.supplementsResetToStandard)
          .font(.tidexLabel)
      }
      .foregroundStyle(Color.tidexTextSecondary)
      .tidexActionLabel()
    }
    .buttonStyle(TidexPressStyle())
  }

  // MARK: - Actions

  private func handleRuleSaved(_ rule: CustomSupplementRuleWithId) {
    if let index = rules.firstIndex(where: { $0.id == rule.id }) {
      // Update existing rule
      rules[index] = rule
    } else {
      // Add new rule
      rules.append(rule)
    }
    userHasModifiedRules = true
  }

  private func deleteRule(_ rule: CustomSupplementRuleWithId) {
    rules.removeAll { $0.id == rule.id }
    userHasModifiedRules = true
  }

  private func resetToStandard() {
    // Clear custom supplements - will return nil on save
    rules = ApplicableSupplements.getApplicableSupplements(
      startTime: shift.startTime,
      endTime: shift.endTime,
      weekday: shiftWeekday,
      rules: tariffRules,
      shiftDate: shift.shiftDate
    )
    nonApplicableRules = []
    hasResetToStandard = hadCustomSupplements || hasResetToStandard
    hadCustomSupplements = false  // Treat as if we never had custom supplements
    userHasModifiedRules = false
  }

  private func saveChanges() {
    UINotificationFeedbackGenerator().notificationOccurred(.success)

    // If all rules were explicitly removed, save empty object to mean "no supplements"
    // (distinct from nil which means "use tariff defaults")
    if rules.isEmpty, nonApplicableRules.isEmpty, hadCustomSupplements || userHasModifiedRules {
      onSave(CustomSupplementsData(rules: []))
      return
    }

    // If no rules and no explicit modification, return nil (use tariff)
    if rules.isEmpty, !hadCustomSupplements {
      onSave(nil)
      return
    }

    // If all rules are non-custom (tariff) and unchanged from original tariff, return nil
    if !hadCustomSupplements, rules.allSatisfy({ !$0.isCustom || $0.isLocal }) {
      // Check if rules match exactly what we'd get from tariff
      let tariffApplicable = ApplicableSupplements.getApplicableSupplements(
        startTime: shift.startTime,
        endTime: shift.endTime,
        weekday: shiftWeekday,
        rules: tariffRules,
        shiftDate: shift.shiftDate
      )
      if rulesMatch(rules, tariffApplicable) {
        onSave(nil)
        return
      }
    }

    // Merge visible rules with non-applicable rules
    let allRules: [CustomSupplementRule] =
      rules.map { $0.toCustomSupplementRule() }
      + nonApplicableRules.map { $0.toCustomSupplementRule() }

    // If all rules were deleted, return empty rules to indicate "no supplements"
    // (Different from nil which means "use tariff")
    let customSupplements = CustomSupplementsData(rules: allRules)
    onSave(customSupplements)
  }

  private func rulesMatch(_ a: [CustomSupplementRuleWithId], _ b: [CustomSupplementRuleWithId])
    -> Bool
  {
    guard a.count == b.count else { return false }

    let sortedA = a.sorted { "\($0.from)-\($0.to)" < "\($1.from)-\($1.to)" }
    let sortedB = b.sorted { "\($0.from)-\($0.to)" < "\($1.from)-\($1.to)" }

    for (ruleA, ruleB) in zip(sortedA, sortedB) {
      if ruleA.from != ruleB.from || ruleA.to != ruleB.to || ruleA.rate != ruleB.rate
        || ruleA.percent != ruleB.percent || ruleA.sourceRule != ruleB.sourceRule
      {
        return false
      }
    }
    return true
  }
}

// MARK: - Preview

private func previewSnapshot(rules: [SupplementRule]) -> WageSnapshot {
  WageSnapshot(
    id: "preview-snapshot", user_id: "user-1", from_date: nil, hourly_wage: 200, wage_level: nil,
    tariff_type_id: nil, supplements: SupplementRulesSnapshot(rules: rules), tax_enabled: nil,
    tax_percentage: nil, break_enabled: nil, break_method: nil, break_threshold_hours: nil,
    break_deduction_minutes: nil, created_at: nil)
}

#Preview("Editor - No Custom") {
  CustomSupplementsEditorSheet(
    shift: ShiftWithComputations(
      shift: ShiftRow(
        id: "preview-1",
        user_id: "user-1",
        shift_date: "2025-01-17",
        start_time: "17:00",
        end_time: "23:00",
        custom_supplements: nil
      ),
      computed: ShiftComputed(
        id: "preview-1",
        durationHours: 6.0,
        paidHours: 5.5,
        basePay: 1_100,
        supplementPay: 90,
        gross: 1_190,
        wagePeriods: [],
        originalWagePeriods: [],
        breakAudit: BreakAudit(
          method: .proportional, thresholdHours: 5.5, deductedHours: 0.5, notes: [])
      ),
      taxEnabled: false,
      taxPercentage: 0
    ),
    currency: "kr",
    wageSnapshot: previewSnapshot(rules: [
      SupplementRule(days: [1, 2, 3, 4, 5], from: "21:00", to: "06:00", rate: 45),
      SupplementRule(days: [6, 7], from: "00:00", to: "24:00", rate: 55),
    ]),
    onSave: { _ in },
    onCancel: {}
  )
}

#Preview("Editor - With Custom") {
  CustomSupplementsEditorSheet(
    shift: ShiftWithComputations(
      shift: ShiftRow(
        id: "preview-2",
        user_id: "user-1",
        shift_date: "2025-01-17",
        start_time: "17:00",
        end_time: "23:00",
        custom_supplements: CustomSupplementsData(rules: [
          CustomSupplementRule(from: "21:00", to: "23:00", rate: 60, percent: nil, isCustom: true)
        ])
      ),
      computed: ShiftComputed(
        id: "preview-2",
        durationHours: 6.0,
        paidHours: 5.5,
        basePay: 1_100,
        supplementPay: 120,
        gross: 1_220,
        wagePeriods: [],
        originalWagePeriods: [],
        breakAudit: BreakAudit(
          method: .proportional, thresholdHours: 5.5, deductedHours: 0.5, notes: [])
      ),
      taxEnabled: false,
      taxPercentage: 0
    ),
    currency: "kr",
    wageSnapshot: previewSnapshot(rules: [
      SupplementRule(days: [1, 2, 3, 4, 5], from: "21:00", to: "06:00", rate: 45)
    ]),
    onSave: { _ in },
    onCancel: {}
  )
}  // swiftlint:disable:this file_length
