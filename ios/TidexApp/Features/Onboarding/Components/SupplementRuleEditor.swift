import SwiftUI

/// Sheet for adding/editing a single supplement rule
/// Uses progressive disclosure: Days → Time → Type → Value
struct SupplementRuleEditor: View {
  let rule: OnboardingSupplementRule?
  let currency: String
  let onSave: (OnboardingSupplementRule) -> Void
  let onCancel: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var editedRule: OnboardingSupplementRule
  @State private var currentStep: EditorStep = .days
  @State private var hasSelectedType: Bool = false

  private enum EditorStep: Int, Comparable {
    case days = 0
    case time = 1
    case type = 2
    case value = 3

    static func < (lhs: Self, rhs: Self) -> Bool {
      lhs.rawValue < rhs.rawValue
    }
  }

  init(
    rule: OnboardingSupplementRule?,
    currency: String = "kr",
    onSave: @escaping (OnboardingSupplementRule) -> Void,
    onCancel: @escaping () -> Void
  ) {
    self.rule = rule
    self.currency = currency
    self.onSave = onSave
    self.onCancel = onCancel
    self._editedRule = State(initialValue: rule ?? OnboardingSupplementRule())
    // If editing an existing rule, show all sections immediately
    let isEditing = rule != nil
    self._hasSelectedType = State(initialValue: isEditing)
    self._currentStep = State(initialValue: isEditing ? .value : .days)
  }

  private var isEditing: Bool {
    rule != nil
  }

  /// Currency configuration for display
  private var currencyConfig: CurrencyOption {
    CurrencyConfig.get(currency)
  }

  /// Hour suffix for rate display (e.g., "kr/t", "$/hr")
  private var hourRateSuffix: String {
    let hourPart = String(localized: .commonPerHourShort)
    return currencyConfig.display == .prefix
      ? "\(currencyConfig.value)\(hourPart)"
      : "\(currencyConfig.value)\(hourPart)"
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        if isEditing {
          editingLayout
        } else {
          addingLayout
        }
      }
      .defaultScrollAnchor(isEditing ? .top : .bottom)
      .scrollDismissesKeyboard(.interactively)
      .safeAreaInset(edge: .bottom, spacing: 0) { saveButton }
      .background(Color.tidexBackground.ignoresSafeArea())
      .navigationTitle(
        rule == nil
          ? String(localized: .onboardingSupplementsAddRule)
          : String(localized: .onboardingSupplementsEditRule)
      )
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .commonCancel)) {
            onCancel()
          }
        }
      }
    }
  }

  /// Editing mode: normal top-to-bottom layout
  private var editingLayout: some View {
    VStack(spacing: Spacing.lg) {
      daysSection
      timeSection
      typeSection
      valueStep
    }
    .padding(.vertical, Spacing.lg)
    .tidexContainerMargins()
    .adaptiveContentWidth()
  }

  /// Adding mode: content starts at bottom, pushes up as steps are added
  private var addingLayout: some View {
    VStack(spacing: Spacing.lg) {
      daysSection
      if currentStep >= .time {
        timeSection
          .transition(MotionTokens.transition(.pageTransition, reduceMotion: reduceMotion))
      }
      if currentStep >= .type {
        typeSection
          .transition(MotionTokens.transition(.pageTransition, reduceMotion: reduceMotion))
      }
      if currentStep >= .value {
        valueStep
          .transition(MotionTokens.transition(.pageTransition, reduceMotion: reduceMotion))
      }
    }
    .padding(.vertical, Spacing.lg)
    .tidexContainerMargins()
    .adaptiveContentWidth()
    .motionAnimation(.pageTransition, value: currentStep, reduceMotion: reduceMotion)
    .onChange(of: currentStep) { _, step in
      // New sections appear below the focused control, so tell VoiceOver which one was added.
      switch step {
      case .days:
        break

      case .time:
        AccessibilityNotification.Announcement(String(localized: .onboardingSupplementsTimeLabel))
          .post()

      case .type:
        AccessibilityNotification.Announcement(String(localized: .onboardingSupplementsTypeLabel))
          .post()

      case .value:
        AccessibilityNotification.Announcement(String(localized: .onboardingSupplementsValueLabel))
          .post()
      }
    }
  }

  private var saveButton: some View {
    OnboardingButton(
      title: String(localized: primaryButtonTitle),
      isEnabled: canSave || canAdvanceToNextStep,
      action: handlePrimaryActionTap
    )
    .tidexContainerMargins()
    .adaptiveContentWidth()
    .padding(.vertical, Spacing.sm)
    .background(Color.tidexBackground)
  }

  // MARK: - Can Save

  private var canSave: Bool {
    !editedRule.days.isEmpty && !editedRule.fromTime.isEmpty && !editedRule.toTime.isEmpty
      && editedRule.value > 0
      && hasSelectedType
  }

  private var canAdvanceToNextStep: Bool {
    switch currentStep {
    case .days:
      return !editedRule.days.isEmpty

    case .time:
      return !editedRule.fromTime.isEmpty && !editedRule.toTime.isEmpty

    case .type:
      return true

    case .value:
      return false
    }
  }

  private var primaryButtonTitle: LocalizedStringResource {
    canSave ? .onboardingSupplementsSave : .commonNext
  }

  private func handlePrimaryActionTap() {
    if canSave {
      Haptics.play(.success)
      onSave(editedRule)
      return
    }

    guard canAdvanceToNextStep else { return }

    Haptics.play(.light)
    MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
      switch currentStep {
      case .days:
        // Pre-filled default times are valid, so allow moving straight to type.
        currentStep =
          (!editedRule.fromTime.isEmpty && !editedRule.toTime.isEmpty)
          ? .type
          : .time

      case .time:
        currentStep = .type

      case .type:
        // Accept the currently shown type as the chosen type when tapping Next.
        hasSelectedType = true
        currentStep = .value

      case .value:
        break
      }
    }
  }

  // MARK: - Value Section

  private var valueSection: some View {
    SupplementValueSection(
      isFixed: editedRule.type == .fixed,
      value: $editedRule.value,
      currency: currency,
      hourRateSuffix: hourRateSuffix
    )
  }

  /// The last step: the amount and whether the supplement adds on top of overlapping ones.
  private var valueStep: some View {
    VStack(spacing: Spacing.lg) {
      valueSection
      addOnSection
    }
  }

  // MARK: - Add-on Section

  /// A rule from a collective agreement follows the agreement, so it has no switch.
  @ViewBuilder
  private var addOnSection: some View {
    if !editedRule.combination.isAgreement {
      SupplementAddOnToggle(
        isOn: Binding(
          get: { editedRule.combination.isAddsOnTop },
          set: { editedRule.combination = editedRule.combination.settingAddsOnTop($0) }
        )
      )
    }
  }

  // MARK: - Type Section

  @ViewBuilder
  private var typeSection: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSupplementsTypeLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      let layout =
        dynamicTypeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(spacing: Spacing.xs))
        : AnyLayout(HStackLayout(spacing: Spacing.sm))
      layout {
        TypeButton(
          title: String(localized: .onboardingSupplementsFixedRate),
          subtitle: hourRateSuffix,
          isSelected: hasSelectedType && editedRule.type == .fixed,
          action: { selectType(.fixed) }
        )

        TypeButton(
          title: String(localized: .onboardingSupplementsPercentRate),
          subtitle: "%",
          isSelected: hasSelectedType && editedRule.type == .percent,
          action: { selectType(.percent) }
        )
      }
    }
  }

  private func selectType(_ type: OnboardingSupplementRule.SupplementType) {
    Haptics.play(.light)
    MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
      // 200 kr an hour is not 200%, so an amount doesn't carry over to the other type.
      if hasSelectedType, editedRule.type != type { editedRule.value = 0 }
      editedRule.type = type
      hasSelectedType = true
      if currentStep == .type { currentStep = .value }
    }
  }
}

extension SupplementRuleEditor {
  // MARK: - Days Section

  @ViewBuilder
  private var daysSection: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSupplementsDaysLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      WeekdayButtons(selection: editedRule.days, toggle: toggleDay)

      quickSelectLayout {
        QuickSelectButton(title: String(localized: .onboardingSupplementsWeekdays)) {
          editedRule.days = Set([1, 2, 3, 4, 5])
          advanceIfNeeded()
        }

        QuickSelectButton(title: String(localized: .onboardingSupplementsWeekend)) {
          editedRule.days = Set([6, 7])
          advanceIfNeeded()
        }

        QuickSelectButton(title: String(localized: .onboardingSupplementsAllDays)) {
          editedRule.days = Set(1...7)
          advanceIfNeeded()
        }
      }
    }
  }

  private func toggleDay(_ day: Int) {
    Haptics.play(.light)
    MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
      if editedRule.days.contains(day) {
        editedRule.days.remove(day)
      } else {
        editedRule.days.insert(day)
      }
      advanceIfNeeded()
    }
  }

  private var quickSelectLayout: AnyLayout {
    dynamicTypeSize >= .xxLarge
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
  }

  private func advanceIfNeeded() {
    if currentStep == .days, !editedRule.days.isEmpty {
      MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
        currentStep = .time
      }
    }
  }

  // MARK: - Time Section

  @ViewBuilder
  private var timeSection: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSupplementsTimeLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      TimeRangePicker(
        startTime: supplementStartTimeBinding,
        endTime: supplementEndTimeBinding,
        showsRecentTimeChips: false
      )
      .onChange(of: editedRule.fromTime) { _, _ in
        advanceFromTimeStepIfReady()
      }
      .onChange(of: editedRule.toTime) { _, _ in
        advanceFromTimeStepIfReady()
      }
    }
  }

  private var supplementStartTimeBinding: Binding<Date?> {
    Binding(
      get: { parseSupplementTime(editedRule.fromTime) },
      set: { newValue in
        editedRule.fromTime = formatSupplementTime(newValue)
      }
    )
  }

  private var supplementEndTimeBinding: Binding<Date?> {
    Binding(
      get: { parseSupplementTime(editedRule.toTime) },
      set: { newValue in
        // The end field shows midnight as 24:00 and it saves as 24:00, so a rule from 00:00 covers
        // the whole day.
        let time = formatSupplementTime(newValue)
        editedRule.toTime = time == "00:00" ? "24:00" : time
      }
    )
  }

  private func advanceFromTimeStepIfReady() {
    guard currentStep == .time,
      !editedRule.fromTime.isEmpty,
      !editedRule.toTime.isEmpty
    else { return }

    MotionTokens.animate(.pageTransition, reduceMotion: reduceMotion) {
      currentStep = .type
    }
  }

  private func parseSupplementTime(_ time: String) -> Date? {
    let parts = time.split(separator: ":")
    guard parts.count == 2,
      let hours = Int(parts[0]),
      let minutes = Int(parts[1]),
      hours >= 0,
      hours <= 24,
      minutes >= 0,
      minutes <= 59
    else {
      return nil
    }

    if hours == 24, minutes != 0 { return nil }  // swiftlint:disable:this conditional_returns_on_newline line_length no_magic_numbers

    return Date.clockTime(hour: hours, minute: minutes)
  }

  private func formatSupplementTime(_ date: Date?) -> String {
    guard let date else { return "" }
    return FormatterCache.hourMinuteFormatter(timeZone: Date.localTimeZone).string(from: date)
  }
}

#Preview {
  SupplementRuleEditor(
    rule: nil,
    onSave: { _ in },
    onCancel: {}
  )
}
