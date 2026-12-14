import SwiftUI

/// Supplement rules for a wage snapshot. Tariff rules are read-only. Custom rules can be
/// added, edited and deleted.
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
          .accessibilityAddTraits(.isHeader)

        Spacer()

        if !usePreset {
          Button(action: onAdd) {
            Image(systemName: "plus")
              .font(.tidexBodyMedium)
              .foregroundStyle(Color.tidexBlueText)
              .frame(minWidth: 44, minHeight: 44)
          }
          .buttonStyle(TidexPressStyle())
          .accessibilityLabel(Text(.supplementsAddRule))
        }
      }

      if usePreset {
        // Read-only preset supplements (from tariff version or fallback)
        Text(.settingsPayEditorSupplementsTariff)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)

        ForEach(SupplementRate.rows(presetRules).enumerated(), id: \.offset) { _, rate in
          SupplementRateRow(rate: rate, currency: currency, style: .agreement)
            .padding(Spacing.xs)
            .background(Color.tidexSurfaceSecondary, in: .rect(cornerRadius: CornerRadius.sm))
        }
      } else {
        // Editable custom supplements
        customSupplements
      }
    }
    .tidexContainerMargins()
    .sensoryFeedback(.impact(weight: .light), trigger: supplements.count)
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
        EditableSupplementRow(rule: rule, currency: currency) {
          onEdit(rule)
        } onDelete: {
          MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
            supplements.removeAll { $0.id == rule.id }
          }
        }
      }
    }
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
