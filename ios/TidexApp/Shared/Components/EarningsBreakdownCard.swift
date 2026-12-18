// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl file_types_order no_grouping_extension
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_magic_numbers
import SwiftUI

struct EarningsBreakdownCard<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    VStack(spacing: Spacing.sm) {
      content
    }
    .padding(Spacing.md)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.xxl)
        .fill(Color.tidexSurfacePrimary)
    )
  }
}

struct EarningsDisclosureRow: View {
  let title: Text
  let amount: String
  let isExpanded: Bool?
  var amountColor: Color = .tidexTextPrimary
  var isCustomized = false

  var body: some View {
    TidexValueRow {
      HStack(alignment: .firstTextBaseline, spacing: Spacing.xs) {
        title
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
          .multilineTextAlignment(.leading)
        if let isExpanded {
          Image(systemName: "chevron.down")
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextMuted)
            .rotationEffect(.degrees(isExpanded ? 180 : 0))
            .accessibilityHidden(true)
        }
        if isCustomized {
          Text(.shiftsCustomized)
            .font(.tidexMicro)
            .foregroundStyle(Color.tidexBlueText)
            .padding(.horizontal, Spacing.xs)
            .padding(.vertical, Spacing.xxs)
            .background(Color.tidexBlue.opacity(0.08), in: Capsule())
        }
      }
    } value: {
      Text(amount)
        .font(.tidexLabel)
        .foregroundStyle(amountColor)
    }
    .frame(minHeight: isExpanded == nil ? nil : 44)
    .contentShape(Rectangle())
    .padding(.vertical, isExpanded == nil ? 0 : -Spacing.xs)
    .accessibilityElement(children: .combine)
  }
}

extension EarningsBreakdownCard {
  struct Row: View {
    let label: String
    let value: String
    var valueColor: Color = .tidexTextPrimary
    var isHighlighted: Bool = false

    var body: some View {
      TidexValueRow {
        Text(label)
          .font(isHighlighted ? .tidexLabel : .tidexSubheadline)
          .foregroundStyle(isHighlighted ? Color.tidexTextPrimary : Color.tidexTextSecondary)
      } value: {
        Text(value)
          .font(isHighlighted ? .tidexTitle2 : .tidexLabel)
          .foregroundStyle(valueColor)
      }
    }
  }
}

struct EarningsBreakdownDetailCard<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    VStack(spacing: Spacing.xxxs) {
      content
    }
    .padding(Spacing.sm)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.lg)
        .fill(Color.tidexSurfaceSecondary.opacity(0.4))
    )
  }
}

/// An indented two-line row under an expanded total: label and amount, then a muted detail line.
/// Kept flat, with no card, so a list of six segments reads as one column of amounts.
struct EarningsBreakdownDetailLine: View {
  let title: String
  let amount: String
  let detail: String?
  var valueColor: Color = .tidexTextPrimary
  var forcesLeftToRight: Bool = false

  @Environment(\.layoutDirection) private var layoutDirection

  /// The amount sits level with the middle of the title and detail lines.
  var body: some View {
    TidexValueRow {
      VStack(alignment: .leading, spacing: 2) {
        Text(title)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
          .environment(\.layoutDirection, forcesLeftToRight ? .leftToRight : layoutDirection)

        if let detail {
          Text(detail)
            .font(.tidexFootnote)
            .monospacedDigit()
            .foregroundStyle(Color.tidexTextMuted)
            .environment(\.layoutDirection, forcesLeftToRight ? .leftToRight : layoutDirection)
        }
      }
    } value: {
      Text(amount)
        .font(.tidexSubheadline)
        .foregroundStyle(valueColor)
    }
    .padding(.leading, Spacing.md)
    .accessibilityElement(children: .combine)
  }
}

struct EarningsSupplementBreakdownDetailCard: View {
  /// Shown only when it adds information, such as "Overtime". Plain supplements need no label.
  let title: String?
  let timeRange: String?
  let hoursAndRate: String
  let amount: String

  init(
    title: String? = nil,
    timeRange: String?,
    hoursAndRate: String,
    amount: String
  ) {
    self.title = title
    self.timeRange = timeRange
    self.hoursAndRate = hoursAndRate
    self.amount = amount
  }

  var body: some View {
    if let timeRange {
      EarningsBreakdownDetailLine(
        title: [title, timeRange].compactMap { $0 }.joined(separator: " · "),
        amount: amount,
        detail: hoursAndRate,
        forcesLeftToRight: true
      )
    } else {
      EarningsBreakdownDetailLine(
        title: title ?? hoursAndRate,
        amount: amount,
        detail: title == nil ? nil : hoursAndRate
      )
    }
  }
}

struct EarningsBreakDeductionDetailCard: View {
  let title: String
  let amount: String
  let detailTitle: String
  let detailValue: String?
  var valueColor: Color = .tidexError
  var forcesLeftToRight: Bool = false

  var body: some View {
    EarningsBreakdownDetailLine(
      title: title,
      amount: amount,
      detail: [detailTitle, detailValue].compactMap { $0 }.joined(separator: " · "),
      valueColor: valueColor,
      forcesLeftToRight: forcesLeftToRight
    )
  }
}
