import SwiftUI
import UIKit

// MARK: - Supplement Rule with ID

/// A custom supplement rule with a unique ID for SwiftUI list management
struct CustomSupplementRuleWithId: Identifiable, Equatable {
  let id: String
  var from: String
  var to: String
  var rate: Double?
  var percent: Double?
  /// true = user-added or modified, false/nil = from tariff (predefined)
  var isCustom: Bool
  /// A copy of a job rule the user added on top of an agreement. It saves as a custom rule, and
  /// the card calls it "Added by you".
  var isLocal = false
  var sourceRule: SupplementRule?

  init(from rule: CustomSupplementRule, id: String = UUID().uuidString) {
    self.id = id
    self.from = rule.from
    self.to = rule.to
    self.rate = rule.rate
    self.percent = rule.percent
    self.isCustom = rule.isCustom ?? false
    self.sourceRule = SupplementRule(
      days: Array(1...7), from: rule.from, to: rule.to, rate: rule.rate, percent: rule.percent,
      stackingGroup: rule.stackingGroup, dates: rule.dates, excludedDates: rule.excludedDates,
      shiftStartDates: rule.shiftStartDates, excludedShiftStartDates: rule.excludedShiftStartDates,
      shiftStartBefore: rule.shiftStartBefore,
      minimumRate: rule.minimumRate, percentageBaseRate: rule.percentageBaseRate)
  }

  init(
    id: String = UUID().uuidString,
    from: String,
    to: String,
    rate: Double? = nil,
    percent: Double? = nil,
    isCustom: Bool = true,
    isLocal: Bool = false,
    sourceRule: SupplementRule? = nil
  ) {
    self.id = id
    self.from = from
    self.to = to
    self.rate = rate
    self.percent = percent
    self.isCustom = isCustom
    self.isLocal = isLocal
    self.sourceRule = sourceRule
  }

  func toCustomSupplementRule() -> CustomSupplementRule {
    CustomSupplementRule(
      from: from,
      to: to,
      rate: rate,
      percent: percent,
      isCustom: isCustom,
      stackingGroup: sourceRule?.stackingGroup,
      dates: sourceRule?.dates, excludedDates: sourceRule?.excludedDates,
      shiftStartDates: sourceRule?.shiftStartDates,
      excludedShiftStartDates: sourceRule?.excludedShiftStartDates,
      shiftStartBefore: sourceRule?.shiftStartBefore,
      minimumRate: sourceRule?.minimumRate, percentageBaseRate: sourceRule?.percentageBaseRate
    )
  }

  /// How this rule combines with the supplements it overlaps. It lives in `sourceRule`, which
  /// `toCustomSupplementRule()` writes to storage.
  var combination: SupplementCombination {
    get { sourceRule?.combination ?? .highestWins }
    set {
      guard newValue != combination else { return }
      var source =
        sourceRule
        ?? SupplementRule(
          days: Array(1...7), from: from, to: to, rate: rate, percent: percent)
      source.combination = newValue
      sourceRule = source
    }
  }

  /// Supplement type based on whether rate or percent is set
  var supplementType: SupplementType {
    if percent != nil {
      return .percent
    }
    return .fixed
  }

  var value: Double {
    percent ?? rate ?? 0
  }

  func formattedValue(currency: String) -> String {
    let currencyConfig = CurrencyConfig.get(currency)
    if let pct = percent {
      let formatted = pct.formatted(
        .number.precision(.fractionLength(0...2)).locale(.appLocale))
      return "\(formatted)%"
    }
    if let r = rate {
      let formatted = r.formatted(
        .number.precision(.fractionLength(r == floor(r) ? 0 : 1)).locale(.appLocale))
      return "\(formatted) \(currencyConfig.value)\(String(localized: .commonPerHourShort))"
    }
    return "-"
  }

  enum SupplementType {
    case fixed
    case percent
  }
}

// MARK: - Shift Supplement Rule Card

/// Card displaying a single supplement rule with edit/delete capabilities
/// Used in the CustomSupplementsEditorSheet for shift-specific supplements
struct ShiftSupplementRuleCard: View {
  let rule: CustomSupplementRuleWithId
  let currency: String
  /// Whether the shift's job follows a collective agreement. Rules from the job read "Tariff" then
  /// and "Job" otherwise.
  let isAgreementShift: Bool
  let onEdit: () -> Void
  let onDelete: () -> Void

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  private var currencyConfig: CurrencyOption {
    CurrencyConfig.get(currency)
  }

  /// Spoken time range, for example "21:00 to 06:00".
  private var timeRangeDescription: String {
    String(
      localized: .calendarAccessibilityTimeRange(rule.from, ShiftCardFormatter.closingTime(rule.to))
    )
  }

  private var badgeTitle: LocalizedStringResource {
    if rule.isLocal { return .supplementsLocal }
    if rule.isCustom { return .supplementsCustom }
    return isAgreementShift ? .supplementsTariff : .supplementsJob
  }

  private var ruleDescription: String {
    var parts = [String(localized: badgeTitle)]
    if rule.combination.isAddsOnTop {
      parts.append(String(localized: .supplementsAddOnTopTag))
    }
    parts.append(timeRangeDescription)
    parts.append(rule.formattedValue(currency: currency))
    return parts.joined(separator: ", ")
  }

  var body: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    layout {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        badges
        Text(verbatim: "\(rule.from) – \(ShiftCardFormatter.closingTime(rule.to))")
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexTextPrimary)
          .environment(\.layoutDirection, .leftToRight)
        Text(rule.formattedValue(currency: currency))
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .monospacedDigit()
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(verbatim: ruleDescription))

      HStack(spacing: Spacing.xs) {
        Button(action: onEdit) {
          actionIcon("pencil", color: .tidexBlueText)
        }
        .accessibilityLabel(Text(.shiftsAccessibilityEditItem(timeRangeDescription)))

        Button(action: onDelete) {
          actionIcon("trash", color: .tidexError)
        }
        .accessibilityLabel(Text(.shiftsAccessibilityDeleteItem(timeRangeDescription)))
      }
      .buttonStyle(TidexPressStyle())
    }
    .padding(Spacing.md)
    .tidexRowSurface(cornerRadius: CornerRadius.lg)
  }

  private var badges: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
    return layout {
      Text(badgeTitle)
        .font(.tidexMicro)
        .foregroundStyle(rule.isCustom ? Color.tidexBlueText : Color.tidexTextSecondary)
        .padding(.horizontal, Spacing.xs)
        .padding(.vertical, Spacing.xxs)
        .background(
          rule.isCustom ? Color.tidexBlue.opacity(0.08) : Color.tidexSurfaceSecondary, in: Capsule()
        )
      if rule.combination.isAddsOnTop { SupplementOnTopTag() }
    }
  }

  private func actionIcon(_ name: String, color: Color) -> some View {
    Image(systemName: name)
      .font(.tidexLabel)
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .foregroundStyle(color)
      .frame(minWidth: 36, minHeight: 36)
      .background(color.opacity(0.08), in: Circle())
      .frame(minWidth: 44, minHeight: 44)
      .contentShape(Rectangle())
      .accessibilityHidden(true)
  }
}

// MARK: - Supplement Rule Editor Sheet

/// Sheet for editing a single supplement rule (time + type + value)
/// Simplified version without days selection since we're in shift context
struct SupplementRuleEditorSheet: View {
  let rule: CustomSupplementRuleWithId?
  /// A rule to fill the form with when adding, such as a suggested holiday supplement.
  let prefill: CustomSupplementRuleWithId?
  /// On an agreement shift every new rule the user adds is paid on top, so the switch is hidden.
  let forcesAddOn: Bool
  let currency: String
  let onSave: (CustomSupplementRuleWithId) -> Void
  let onCancel: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var fromTime: Date?
  @State private var toTime: Date?
  @State private var supplementType: CustomSupplementRuleWithId.SupplementType = .fixed
  @State private var value: Double = 45
  @State private var addsOnTop: Bool = false

  private var isEditing: Bool { rule != nil }

  /// The rule the form starts from.
  private var seed: CustomSupplementRuleWithId? { rule ?? prefill }

  /// A rule from an agreement follows the agreement, so it has no switch.
  private var showsAddOnSwitch: Bool {
    !forcesAddOn && !(seed?.combination.isAgreement ?? false)
  }

  private var currencyConfig: CurrencyOption {
    CurrencyConfig.get(currency)
  }

  private var hourRateSuffix: String {
    let hourPart = String(localized: .commonPerHourShort)
    return "\(currencyConfig.value)\(hourPart)"
  }

  init(
    rule: CustomSupplementRuleWithId?,
    prefill: CustomSupplementRuleWithId? = nil,
    forcesAddOn: Bool = false,
    currency: String = "kr",
    onSave: @escaping (CustomSupplementRuleWithId) -> Void,
    onCancel: @escaping () -> Void
  ) {
    self.rule = rule
    self.prefill = prefill
    self.forcesAddOn = forcesAddOn
    self.currency = currency
    self.onSave = onSave
    self.onCancel = onCancel

    // Initialize state from the rule being edited, or from the suggestion being added
    if let existingRule = rule ?? prefill {
      _fromTime = State(initialValue: parseTime(existingRule.from))
      _toTime = State(initialValue: parseTime(existingRule.to))
      _supplementType = State(initialValue: existingRule.supplementType)
      _value = State(initialValue: existingRule.value)
      _addsOnTop = State(initialValue: existingRule.combination.isAddsOnTop)
    } else {
      // Defaults for new rule
      _fromTime = State(initialValue: parseTime("21:00"))
      _toTime = State(initialValue: parseTime("06:00"))
      _supplementType = State(initialValue: .fixed)
      _value = State(initialValue: defaultValue(for: .fixed))
    }
  }

  private func parseTime(_ timeString: String) -> Date? {
    // The fields hold a time of day; the end field shows midnight as 24:00.
    let clock = timeString.hasPrefix("24:00") ? "00:00" : String(timeString.prefix(5))
    return FormatterCache.hourMinuteFormatter().date(from: clock)
  }

  /// The end time to store. An end at midnight is 24:00, and a rule from 00:00 to 24:00 covers the
  /// whole day.
  private func savedToTime(_ toTime: Date) -> String {
    let picked = toTime.toHourMinuteString()
    return picked == "00:00" ? "24:00" : picked
  }

  private func defaultValue(for type: CustomSupplementRuleWithId.SupplementType) -> Double {
    switch type {
    case .fixed:
      switch currencyConfig.wageRangeTier {
      case .high: return 45
      case .medium: return 5
      case .low: return 50
      case .veryLow: return 500
      case .ultraLow: return 5_000  // swiftlint:disable:this no_magic_numbers
      }

    case .percent:
      return 50
    }
  }

  private var canSave: Bool {
    value > 0 && fromTime != nil && toTime != nil
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          timeSection
          typeSection
          SupplementValueSection(
            isFixed: supplementType == .fixed, value: $value, currency: currency,
            hourRateSuffix: hourRateSuffix)

          if showsAddOnSwitch { SupplementAddOnToggle(isOn: $addsOnTop) }
        }
        .padding(.vertical, Spacing.lg)
        .tidexContainerMargins()
      }
      .scrollDismissesKeyboard(.interactively)
      .scrollBounceBehavior(.basedOnSize)
      .background(Color.tidexBackground)
      .navigationTitle(
        isEditing
          ? String(localized: .onboardingSupplementsEditRule)
          : String(localized: .onboardingSupplementsAddRule)
      )
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .commonCancel), action: onCancel)
            .foregroundStyle(Color.tidexTextSecondary)
        }
        ToolbarItem(placement: .confirmationAction) {
          TidexSaveButton(isSaving: false, canSave: canSave, action: saveRule)
        }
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

      // Typed fields, so an end of 24:00 can be written.
      TimeRangePicker(startTime: $fromTime, endTime: $toTime, showsRecentTimeChips: false)
    }
  }

  // MARK: - Type Section

  @ViewBuilder
  private var typeSection: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSupplementsTypeLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      stackedAtAccessibilitySizes(spacing: Spacing.sm) {
        typeButton(.fixed, title: .onboardingSupplementsFixedRate, subtitle: hourRateSuffix)
        typeButton(.percent, title: .onboardingSupplementsPercentRate, subtitle: "%")
      }
    }
  }

  /// Lays out side-by-side controls in a row, and in a column at accessibility text sizes.
  private func stackedAtAccessibilitySizes<Content: View>(
    spacing: CGFloat, @ViewBuilder content: () -> Content
  ) -> some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: spacing)) : AnyLayout(HStackLayout(spacing: spacing))
    return layout { content() }
  }

  private func typeButton(
    _ type: CustomSupplementRuleWithId.SupplementType,
    title: LocalizedStringResource,
    subtitle: String
  ) -> some View {
    TypeButton(
      title: String(localized: title), subtitle: subtitle, isSelected: supplementType == type
    ) {
      Haptics.play(.light)
      withAnimation(reduceMotion ? nil : .default) {
        supplementType = type
        value = defaultValue(for: type)
      }
    }
  }

  private var editedSourceRule: SupplementRule? {
    guard let rule, let source = rule.sourceRule else { return nil }
    if rule.rate == (supplementType == .fixed ? value : nil),
      rule.percent == (supplementType == .percent ? value : nil)
    {
      return source
    }
    return SupplementRule(
      days: source.days, from: source.from, to: source.to,
      stackingGroup: source.stackingGroup, dates: source.dates, excludedDates: source.excludedDates,
      shiftStartDates: source.shiftStartDates,
      excludedShiftStartDates: source.excludedShiftStartDates,
      shiftStartBefore: source.shiftStartBefore)
  }

  private func saveRule() {
    guard let fromTime, let toTime else { return }
    Haptics.play(.success)

    var newRule = CustomSupplementRuleWithId(
      id: rule?.id ?? UUID().uuidString,
      from: fromTime.toHourMinuteString(),
      to: savedToTime(toTime),
      rate: supplementType == .fixed ? value : nil,
      percent: supplementType == .percent ? value : nil,
      isCustom: true,
      sourceRule: editedSourceRule
    )
    // A rule that stays on keeps its group, and one the user never switched on stays ungrouped.
    // Only a new rule is forced on top. An agreement's ungrouped rule must keep competing when
    // its time or amount is edited.
    newRule.combination = (seed?.combination ?? .highestWins).settingAddsOnTop(
      addsOnTop || (forcesAddOn && rule == nil))

    onSave(newRule)
  }
}

// MARK: - Preview

#Preview("Rule Card") {
  VStack(spacing: Spacing.md) {
    ShiftSupplementRuleCard(
      rule: CustomSupplementRuleWithId(
        from: "21:00",
        to: "06:00",
        rate: 45,
        isCustom: false
      ),
      currency: "kr",
      isAgreementShift: true,
      onEdit: {},
      onDelete: {}
    )

    ShiftSupplementRuleCard(
      rule: CustomSupplementRuleWithId(
        from: "18:00",
        to: "22:00",
        percent: 50,
        isCustom: true
      ),
      currency: "kr",
      isAgreementShift: true,
      onEdit: {},
      onDelete: {}
    )
  }
  .padding()
  .background(Color.tidexBackground)
}

#Preview("Editor Sheet - New") {
  SupplementRuleEditorSheet(
    rule: nil,
    currency: "kr",
    onSave: { _ in },
    onCancel: {}
  )
}

#Preview("Editor Sheet - Edit") {
  SupplementRuleEditorSheet(
    rule: CustomSupplementRuleWithId(
      from: "21:00",
      to: "06:00",
      rate: 45,
      isCustom: false
    ),
    currency: "kr",
    onSave: { _ in },
    onCancel: {}
  )
}
