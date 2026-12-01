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
  var sourceRule: SupplementRule?

  /// Initialize from a CustomSupplementRule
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

  /// Initialize with explicit values
  init(
    id: String = UUID().uuidString,
    from: String,
    to: String,
    rate: Double? = nil,
    percent: Double? = nil,
    isCustom: Bool = true,
    sourceRule: SupplementRule? = nil
  ) {
    self.id = id
    self.from = from
    self.to = to
    self.rate = rate
    self.percent = percent
    self.isCustom = isCustom
    self.sourceRule = sourceRule
  }

  /// Convert back to CustomSupplementRule for storage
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

  /// Current value (either rate or percent)
  var value: Double {
    percent ?? rate ?? 0
  }

  /// Formatted value string for display
  func formattedValue(currency: String) -> String {
    let currencyConfig = CurrencyConfig.get(currency)
    if let pct = percent {
      return "\(Int(pct))%"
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

  /// Currency configuration for display
  private var currencyConfig: CurrencyOption {
    CurrencyConfig.get(currency)
  }

  /// Spoken time range, for example "21:00 to 06:00".
  private var timeRangeDescription: String {
    String(localized: .calendarAccessibilityTimeRange(rule.from, rule.to))
  }

  private var badgeTitle: LocalizedStringResource {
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
    HStack(spacing: Spacing.sm) {
      // Badge and content
      VStack(alignment: .leading, spacing: Spacing.xs) {
        // Badge
        HStack(spacing: Spacing.xs) {
          Text(badgeTitle)
            .font(.tidexMicro)
            .foregroundStyle(rule.isCustom ? Color.tidexBlueText : Color.tidexTextSecondary)
            .padding(.horizontal, Spacing.xs)
            .padding(.vertical, 3)
            .background(
              Capsule()
                .fill(
                  rule.isCustom
                    ? Color.tidexBlue.opacity(0.15)
                    : Color.tidexSurfaceSecondary)
            )

          if rule.combination.isAddsOnTop {
            SupplementOnTopTag()
          }

          Spacer()
        }

        // Time range
        HStack(spacing: Spacing.xxs) {
          Text(rule.from)
            .font(.tidexBodyMedium)
            .foregroundStyle(Color.tidexTextPrimary)

          Text("–")
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextMuted)

          Text(rule.to)
            .font(.tidexBodyMedium)
            .foregroundStyle(Color.tidexTextPrimary)
        }

        // Value
        Text(rule.formattedValue(currency: currency))
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(verbatim: ruleDescription))

      Spacer()

      // Actions
      HStack(spacing: Spacing.xs) {
        // Edit button
        Button(action: onEdit) {
          Image(systemName: "pencil")
            .font(.tidexLabel)
            .foregroundStyle(Color.tidexTextPrimary)
            .frame(minWidth: 36, minHeight: 36)
            .background(Color.tidexBlue.opacity(0.1))
            .clipShape(Circle())
            .contentShape(Rectangle())
            .frame(minWidth: 44, minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(.shiftsAccessibilityEditItem(timeRangeDescription)))

        // Delete button
        Button(action: onDelete) {
          Image(systemName: "trash")
            .font(.tidexLabel)
            .foregroundStyle(Color.tidexError)
            .frame(minWidth: 36, minHeight: 36)
            .background(Color.tidexError.opacity(0.1))
            .clipShape(Circle())
            .contentShape(Rectangle())
            .frame(minWidth: 44, minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(.shiftsAccessibilityDeleteItem(timeRangeDescription)))
      }
    }
    .padding(Spacing.md)
    .background(Color.tidexSurfacePrimary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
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
  @State private var fromTime = Date()  // swiftlint:disable:this explicit_type_interface
  @State private var toTime = Date()  // swiftlint:disable:this explicit_type_interface
  @State private var supplementType: CustomSupplementRuleWithId.SupplementType = .fixed
  @State private var value: Double = 45
  @State private var valueInputText: String = ""
  @State private var showingValueInput: Bool = false
  @State private var addsOnTop: Bool = false
  @FocusState private var isValueInputFocused: Bool

  private var isEditing: Bool { rule != nil }

  /// The rule the form starts from.
  private var seed: CustomSupplementRuleWithId? { rule ?? prefill }

  /// A rule from an agreement follows the agreement, so it has no switch.
  private var showsAddOnSwitch: Bool {
    !forcesAddOn && !(seed?.combination.isAgreement ?? false)
  }

  /// Currency configuration for display
  private var currencyConfig: CurrencyOption {
    CurrencyConfig.get(currency)
  }

  /// Hour suffix for rate display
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
      _fromTime = State(initialValue: parseTime(existingRule.from) ?? Date())
      _toTime = State(initialValue: parseTime(existingRule.to) ?? Date())
      _supplementType = State(initialValue: existingRule.supplementType)
      _value = State(initialValue: existingRule.value)
      _addsOnTop = State(initialValue: existingRule.combination.isAddsOnTop)
    } else {
      // Defaults for new rule
      _fromTime = State(initialValue: parseTime("21:00") ?? Date())
      _toTime = State(initialValue: parseTime("06:00") ?? Date())
      _supplementType = State(initialValue: .fixed)
      _value = State(initialValue: defaultValue(for: .fixed))
    }
  }

  private func parseTime(_ timeString: String) -> Date? {
    // A picker holds a time of day, so 24:00 shows as midnight.
    let clock = timeString.hasPrefix("24:00") ? "00:00" : String(timeString.prefix(5))
    return FormatterCache.hourMinuteFormatter().date(from: clock)
  }

  /// The end time to store. A rule that ended at 24:00 keeps it when the picker stays at midnight.
  private var savedToTime: String {
    let picked = formatTime(toTime)
    guard picked == "00:00", seed?.to.hasPrefix("24:00") == true else { return picked }
    return "24:00"
  }

  private func formatTime(_ date: Date) -> String {
    date.toHourMinuteString()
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
    value > 0
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          // Time section
          timeSection

          // Type section
          typeSection

          // Value section
          valueSection

          if showsAddOnSwitch {
            SupplementAddOnToggle(isOn: $addsOnTop)
          }
        }
        .padding(Spacing.lg)
      }
      .background(Color.tidexBackground)
      .navigationTitle(
        isEditing
          ? String(localized: .onboardingSupplementsEditRule)
          : String(localized: .onboardingSupplementsAddRule)
      )
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .commonCancel)) {
            onCancel()
          }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button(String(localized: .commonSave)) {
            saveRule()
          }
          .fontWeight(.semibold)
          .disabled(!canSave)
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

      stackedAtAccessibilitySizes(spacing: Spacing.md) {
        // From time
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          Text(.onboardingSupplementsFrom)
            .font(.tidexCaptionRegular)
            .foregroundStyle(Color.tidexTextMuted)

          DatePicker(
            String(localized: .onboardingSupplementsFrom),
            selection: $fromTime,
            displayedComponents: .hourAndMinute
          )
          .datePickerStyle(.compact)
          .labelsHidden()
        }
        .frame(maxWidth: .infinity)
        .padding(Spacing.sm)
        .background(Color.tidexSurfaceSecondary)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))

        // To time
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          Text(.onboardingSupplementsTo)
            .font(.tidexCaptionRegular)
            .foregroundStyle(Color.tidexTextMuted)

          DatePicker(
            String(localized: .onboardingSupplementsTo),
            selection: $toTime,
            displayedComponents: .hourAndMinute
          )
          .datePickerStyle(.compact)
          .labelsHidden()
        }
        .frame(maxWidth: .infinity)
        .padding(Spacing.sm)
        .background(Color.tidexSurfaceSecondary)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
      }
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
    Button {
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      withAnimation(reduceMotion ? nil : .default) {
        supplementType = type
        value = defaultValue(for: type)
      }
    } label: {
      VStack(spacing: Spacing.xxs) {
        Text(title)
          .font(supplementType == type ? .tidexLabelStrong : .tidexLabel)
          .foregroundStyle(
            supplementType == type ? Color.tidexTextPrimary : Color.tidexTextSecondary)

        Text(verbatim: subtitle)
          .font(.tidexCaptionRegular)
          .foregroundStyle(Color.tidexTextMuted)
      }
      .frame(maxWidth: .infinity)
      .frame(minHeight: 64)
      .background(
        supplementType == type
          ? Color.tidexBrandPrimary.opacity(0.08) : Color.tidexSurfaceSecondary
      )
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
      .overlay(
        RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous)
          .stroke(
            supplementType == type ? Color.tidexBrandPrimary : Color.tidexBorder,
            lineWidth: supplementType == type ? 2 : 1)
      )
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(supplementType == type ? .isSelected : [])
  }

  // MARK: - Value Section

  @ViewBuilder
  private var valueSection: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.onboardingSupplementsValueLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      quickValueButtons

      // Slider with value display
      VStack(spacing: Spacing.xs) {
        HStack {
          if showingValueInput {
            valueInputField
          } else {
            valueDisplayButton
          }
          Spacer()
        }

        Slider(
          value: $value,
          in: valueRange,
          step: 1,
          onEditingChanged: { isEditing in
            if isEditing {
              UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
          }
        )
        .tint(.tidexTextPrimary)
        .accessibilityLabel(Text(.onboardingSupplementsValueLabel))
        .accessibilityValue(Text(verbatim: spokenValue(value)))
      }
      .padding(Spacing.md)
      .background(Color.tidexSurfaceSecondary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
    }
  }

  private var quickValueButtons: some View {
    Group {
      if dynamicTypeSize.isAccessibilitySize {
        LazyVGrid(
          columns: [GridItem(.adaptive(minimum: 96), spacing: Spacing.xs)],
          alignment: .leading, spacing: Spacing.xs
        ) {
          ForEach(quickValues, id: \.self) { quickValue in
            quickValueButton(quickValue)
          }
        }
      } else {
        HStack(spacing: Spacing.xs) {
          ForEach(quickValues, id: \.self) { quickValue in
            quickValueButton(quickValue)
          }
        }
      }
    }
  }

  /// Spoken amount with its unit, for example "45 kr/h" or "50%".
  private func spokenValue(_ amount: Double) -> String {
    let formatted = formatValueWithDecimals(amount)
    return supplementType == .fixed ? "\(formatted) \(hourRateSuffix)" : "\(formatted)%"
  }

  private func quickValueButton(_ quickValue: Double) -> some View {
    Button {
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      withAnimation(reduceMotion ? nil : .default) {
        value = quickValue
      }
    } label: {
      Text(quickValueTitle(quickValue))
        .font(value == quickValue ? .tidexLabelStrong : .tidexLabel)
        .foregroundStyle(value == quickValue ? Color.tidexTextOnBrand : Color.tidexTextSecondary)
        .padding(.horizontal, Spacing.sm)
        .padding(.vertical, Spacing.xs)
        .background(
          value == quickValue ? Color.tidexBrandPrimary : Color.tidexSurfaceSecondary
        )
        .clipShape(Capsule())
        .overlay(
          Capsule()
            .stroke(value == quickValue ? Color.clear : Color.tidexBorder, lineWidth: 1)
        )
    }
    .buttonStyle(.plain)
    .accessibilityLabel(Text(verbatim: spokenValue(quickValue)))
    .accessibilityInputLabels([Text(verbatim: quickValueTitle(quickValue))])
    .accessibilityAddTraits(value == quickValue ? .isSelected : [])
  }

  private func quickValueTitle(_ quickValue: Double) -> String {
    supplementType == .fixed ? "+\(Int(quickValue))" : "\(Int(quickValue))%"
  }

  /// Editable input field
  private var valueInputField: some View {
    HStack(spacing: Spacing.xxs) {
      valueTextField

      Text(supplementType == .fixed ? hourRateSuffix : "%")
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextMuted)
    }
  }

  private var valueTextField: some View {
    TextField("", text: $valueInputText)
      .accessibilityLabel(Text(.onboardingSupplementsValueLabel))
      .font(.tidexLargeTitle)
      .foregroundStyle(Color.tidexBlueText)
      .keyboardType(.decimalPad)
      .multilineTextAlignment(.leading)
      .focused($isValueInputFocused)
      .onAppear { isValueInputFocused = true }
      .frame(minWidth: 80)
      .padding(.horizontal, Spacing.xxs)
      .padding(.vertical, Spacing.micro)
      .background(Color.tidexBlue.opacity(0.15))
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.xs, style: .continuous))
      .overlay(
        RoundedRectangle(cornerRadius: CornerRadius.xs, style: .continuous)
          .stroke(Color.tidexBlue, lineWidth: 2)
      )
      .onChange(of: isValueInputFocused) { _, focused in
        if !focused {
          applyValueInput()
        }
      }
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button(String(localized: .commonDone)) {
            applyValueInput()
          }
          .fontWeight(.semibold)
        }
      }
  }

  /// Tappable display
  @ViewBuilder
  private var valueDisplayButton: some View {
    Button {
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      valueInputText = formatValueWithDecimals(value)
      showingValueInput = true
    } label: {
      Text(formatValueWithDecimals(value))
        .font(.tidexLargeTitle)
        .foregroundStyle(Color.tidexBlueText)
        .contentTransition(reduceMotion ? .identity : .numericText())
        .padding(.horizontal, Spacing.xxs)
        .padding(.vertical, Spacing.micro)
        .background(Color.tidexBlue.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.xs, style: .continuous))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(Text(.onboardingSupplementsValueLabel))
    .accessibilityValue(Text(verbatim: spokenValue(value)))

    Text(supplementType == .fixed ? hourRateSuffix : "%")
      .font(.tidexLabel)
      .foregroundStyle(Color.tidexTextMuted)
      .accessibilityHidden(true)
  }

  private var quickValues: [Double] {
    switch supplementType {
    case .fixed:
      switch currencyConfig.wageRangeTier {
      case .high:
        return [22, 45, 55, 110, 115]

      case .medium:
        return [2, 5, 10, 15, 20]

      case .low:
        return [10, 25, 50, 75, 100]

      case .veryLow:
        return [100, 250, 500, 750, 1_000]  // swiftlint:disable:this no_magic_numbers

      case .ultraLow:
        return [1_000, 2_500, 5_000, 7_500, 10_000]  // swiftlint:disable:this no_magic_numbers
      }

    case .percent:
      return [25, 50, 100, 150]
    }
  }

  private var valueRange: ClosedRange<Double> {
    switch supplementType {
    case .fixed:
      switch currencyConfig.wageRangeTier {
      case .high: return 1...200
      case .medium: return 1...50
      case .low: return 1...500
      case .veryLow: return 1...2_000  // swiftlint:disable:this no_magic_numbers switch_case_on_newline
      case .ultraLow: return 1...20_000  // swiftlint:disable:this no_magic_numbers switch_case_on_newline
      }

    case .percent:
      return 1...200
    }
  }

  private func formatValueWithDecimals(_ value: Double) -> String {
    value.formatted(.number.precision(.fractionLength(0...2)).locale(.appLocale))
  }

  private func applyValueInput() {
    let normalized = valueInputText.replacingOccurrences(of: ",", with: ".")
    if let parsed = Double(normalized) {
      let clamped = min(max(parsed, valueRange.lowerBound), valueRange.upperBound)
      let rounded = (clamped * 100).rounded() / 100
      value = rounded
    }
    showingValueInput = false
    isValueInputFocused = false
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
    UINotificationFeedbackGenerator().notificationOccurred(.success)

    var newRule = CustomSupplementRuleWithId(
      id: rule?.id ?? UUID().uuidString,
      from: formatTime(fromTime),
      to: savedToTime,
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
