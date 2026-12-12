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
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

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

        ForEach(presetRules.indices, id: \.self) { index in
          presetSupplementRow(presetRules[index])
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

  @ViewBuilder
  private func presetSupplementRow(_ rule: SupplementRule) -> some View {
    rowLayout {
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(formatDays(rule.days))
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextPrimary)

        Text("\(rule.from) - \(rule.to)")
          .monospacedDigit()
          .font(.tidexCaptionRegular)
          .foregroundStyle(Color.tidexTextSecondary)
      }

      if !dynamicTypeSize.isAccessibilitySize {
        Spacer()
      }

      Text(formatRuleValue(rule))
        .monospacedDigit()
        .font(.tidexLabelStrong)
        .foregroundStyle(Color.tidexBlueText)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(Spacing.xs)
    .background(Color.tidexSurfaceSecondary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
    .accessibilityElement(children: .combine)
  }

  private var rowLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
      : AnyLayout(HStackLayout())
  }

  private func formatDays(_ days: [Int]) -> String {
    let sortedDays = days.sorted()

    if sortedDays == [1, 2, 3, 4, 5] {
      return String(localized: .daysWeekdays)
    }
    if sortedDays == [6, 7] || sortedDays == [0, 6] {  // swiftlint:disable:this no_magic_numbers
      return String(localized: .daysWeekend)
    }
    if sortedDays == Array(1...7) || sortedDays == Array(0...6) {  // swiftlint:disable:this no_magic_numbers
      return String(localized: .daysAllDays)
    }

    let dayNames = [
      String(localized: .daysShortSun),
      String(localized: .daysShortMon),
      String(localized: .daysShortTue),
      String(localized: .daysShortWed),
      String(localized: .daysShortThu),
      String(localized: .daysShortFri),
      String(localized: .daysShortSat),
    ]

    return sortedDays.map { dayNames[$0 % 7] }.joined(separator: ", ")
  }

  private func formatRuleValue(_ rule: SupplementRule) -> String {
    OnboardingSupplementRule(from: rule).valueDescription(locale: .appLocale, currency: currency)
  }
}

struct EditableSupplementRow: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  let rule: OnboardingSupplementRule
  let currency: String
  let onEdit: () -> Void
  let onDelete: () -> Void

  private var ruleSummary: String {
    let summary = "\(rule.spokenDaysDescription), \(rule.timeDescription)"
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
