import SwiftUI

/// Supplement rules for a wage snapshot. On an agreement the agreement's rules are read-only and
/// the user's local rules on top of them can be added, edited and deleted. On custom pay every
/// rule can be.
struct SupplementsEditorSection: View {
  let usePreset: Bool
  let presetRules: [SupplementRule]
  @Binding var supplements: [OnboardingSupplementRule]
  let currency: String
  let onAdd: () -> Void
  let onEdit: (OnboardingSupplementRule) -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack {
        Text(.settingsPayEditorSupplementsTitle)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexTextPrimary)
          .labelInset(CornerRadius.lg)
          .accessibilityAddTraits(.isHeader)

        Spacer()

        if !usePreset { addButton }
      }

      if usePreset {
        Text(.settingsPayEditorSupplementsTariff)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .labelInset(CornerRadius.lg)

        ForEach(SupplementRate.rows(presetRules.agreementRules).enumerated(), id: \.offset) {
          _, rate in
          SupplementRateRow(rate: rate, currency: currency, style: .agreement)
            .padding(Spacing.xs)
            .background(Color.tidexSurfaceSecondary, in: .rect(cornerRadius: CornerRadius.sm))
        }

        localSupplements
      } else {
        customSupplements
      }
    }
    .tidexContainerMargins()
    .sensoryFeedback(.impact(weight: .light), trigger: supplements.count)
  }

  private var addButton: some View {
    Button(action: onAdd) {
      Image(systemName: "plus")
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexBlueText)
        .frame(minWidth: 44, minHeight: 44)
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.supplementsAddRule))
  }

  /// The user's own rules on top of an agreement.
  private var localSupplements: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      HStack {
        Text(.supplementsLocal)
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexTextPrimary)
          .labelInset(CornerRadius.lg)
          .accessibilityAddTraits(.isHeader)

        Spacer()

        addButton
      }

      Text(.supplementsLocalHint)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
        .labelInset(CornerRadius.lg)

      let stackingRuleIds = stackingLocalRuleIds
      ForEach(supplements.filter(\.isLocal)) { rule in
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          ruleRow(rule)
          if stackingRuleIds.contains(rule.id) { StackingWarning() }
        }
      }
    }
    .padding(.top, Spacing.sm)
  }

  /// The user's rules that pay on top of an agreement rule for the same hours.
  private var stackingLocalRuleIds: Set<UUID> {
    let localRules = supplements.filter(\.isLocal)
    let agreementRules = presetRules.agreementRules
    let conflicts = (agreementRules + localRules.map { $0.toSupplementRule() }).stackingConflicts()
    return Set(conflicts.map { localRules[$0.localIndex - agreementRules.count].id })
  }

  private func ruleRow(_ rule: OnboardingSupplementRule) -> some View {
    EditableSupplementRow(rule: rule, currency: currency) {
      onEdit(rule)
    } onDelete: {
      MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
        supplements.removeAll { $0.id == rule.id }
      }
    }
  }

  @ViewBuilder
  private var customSupplements: some View {
    if supplements.isEmpty {
      Text(.settingsPayEditorSupplementsEmpty)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextMuted)
        .padding(Spacing.sm)
        .frame(maxWidth: .infinity)
        .background(Color.tidexSurfaceSecondary)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
    } else {
      ForEach(supplements) { rule in
        ruleRow(rule)
      }
    }
  }
}

/// Tells the user that a rule of their own is paid in addition to an agreement supplement.
private struct StackingWarning: View {
  var body: some View {
    Label {
      Text(.supplementsStackingWarning)
    } icon: {
      Image(systemName: "exclamationmark.triangle.fill")
    }
    .font(.tidexFootnote)
    .foregroundStyle(Color.tidexWarning)
    .fixedSize(horizontal: false, vertical: true)
    .padding(.horizontal, Spacing.sm)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(.supplementsStackingWarningAccessibility))
  }
}

struct EditableSupplementRow: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  let rule: OnboardingSupplementRule
  let currency: String
  let onEdit: () -> Void
  let onDelete: () -> Void

  private var datedRate: SupplementRate? {
    guard rule.sourceRule != nil, let rate = SupplementRate.rows([rule.toSupplementRule()]).first,
      rate.hasDetails
    else { return nil }
    return rate
  }

  private var ruleSummary: String {
    let summary =
      datedRate.map { "\($0.title), \($0.subtitle)" }
      ?? "\(rule.spokenDaysDescription), \(rule.timeDescription)"
    guard rule.combination.isAddsOnTop else { return summary }
    return "\(summary), \(String(localized: .supplementsAddOnTopTag))"
  }

  var body: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
    layout {
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        if let datedRate {
          SupplementRateRow(rate: datedRate, currency: currency, style: .agreement)
        } else {
          weeklyRate
        }
        if rule.combination.isAddsOnTop { SupplementOnTopTag() }
      }
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)

      rowActions
    }
    .padding(Spacing.sm)
    .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.lg))
  }

  @ViewBuilder private var weeklyRate: some View {
    Text(rule.daysDescription)
      .font(.tidexButton)
      .foregroundStyle(Color.tidexTextPrimary)

    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xs) {
        time
        value
      }
      VStack(alignment: .leading, spacing: Spacing.micro) {
        time
        value
      }
    }
    .monospacedDigit()
  }

  private var rowActions: some View {
    HStack(spacing: Spacing.xxs) {
      Button(action: onEdit) {
        icon("pencil", tint: .tidexBlueText)
      }
      .accessibilityLabel(Text(.supplementsEditRuleAccessibility(ruleSummary)))

      Button(action: onDelete) {
        icon("trash", tint: .tidexError)
      }
      .accessibilityLabel(Text(.supplementsDeleteRuleAccessibility(ruleSummary)))
    }
    .buttonStyle(TidexPressStyle())
  }

  private var time: some View {
    Text(rule.timeDescription)
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextSecondary)
  }

  private var value: some View {
    Text(rule.valueDescription(locale: Locale.current, currency: currency))
      .font(.tidexLabelStrong)
      .foregroundStyle(Color.tidexBlueText)
  }

  private func icon(_ name: String, tint: Color) -> some View {
    Image(systemName: name)
      .font(.tidexBodyMedium)
      .foregroundStyle(tint)
      .frame(minWidth: 36, minHeight: 36)
      .background(tint.opacity(0.08), in: Circle())
      .frame(minWidth: 44, minHeight: 44)
      .contentShape(Rectangle())
      .accessibilityHidden(true)
  }
}
