import SwiftUI

/// The prominent way to record new pay terms. It asks what changed, then opens that editor.
struct AddPayChangeButton: View {
  let onSelect: (WageSnapshotEditorSection) -> Void
  /// Offers a payday change when set. Two-weekly pay has no monthly payday to change.
  var onSelectPayday: (() -> Void)?
  @State private var isAsking = false

  var body: some View {
    Button {
      isAsking = true
    } label: {
      Label(.settingsPayTimelineAddChange, systemImage: "plus")
        .font(.tidexLabelStrong)
        .foregroundStyle(Color.tidexTextOnBrand)
        .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
        .background(Color.tidexBlue, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("pay-history.add-change")
    .accessibilityHint(Text(.settingsPayTimelineAddChangeHint))
    .sensoryFeedback(.impact(weight: .light), trigger: isAsking) { _, new in new }
    .confirmationDialog(
      String(localized: .settingsPayAddChangeQuestion), isPresented: $isAsking,
      titleVisibility: .visible
    ) {
      ForEach(WageSnapshotEditorSection.allCases, id: \.self) { section in
        Button(String(localized: section.title)) { onSelect(section) }
      }
      if let onSelectPayday {
        Button(String(localized: .settingsPayCurrentPayday), action: onSelectPayday)
      }
    }
  }
}

extension WageSnapshotEditorSection {
  var title: LocalizedStringResource {
    switch self {
    case .wage: .settingsPayReviewHourlyWage
    case .supplements: .settingsPayEditorSupplementsTitle
    case .overtime: .settingsPayEditorOvertimeTitle
    case .tax: .settingsPayEditorTaxTitle
    case .breaks: .settingsPayEditorBreakTitle
    }
  }
}

/// Saved wage entries and payday changes, newest first, each with what it changed.
struct WageHistoryTimelineView: View {
  let items: [PayHistoryItem]
  let currency: String
  let onSelect: (WageSnapshot) -> Void
  let onSelectPayday: (PaydayTimeline.Change) -> Void

  var body: some View {
    PaySettingsSection(
      title: .settingsPayTimelineTitle, footer: Text(.settingsPayTimelineInfoTip)
    ) {
      if items.isEmpty {
        Text(.settingsPayTimelineEmpty)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
          .frame(maxWidth: .infinity)
          .padding(Spacing.xl)
      } else {
        ForEach(items) { item in
          if item.id != items.first?.id {
            PaySettingsRowDivider()
          }
          row(item)
        }
      }
    }
  }

  @ViewBuilder
  private func row(_ item: PayHistoryItem) -> some View {
    switch item {
    case .wage(let entry):
      let summary = WageEntrySummary(entry: entry, currency: currency)
      HistoryRow(
        id: item.id, title: entry.title, headline: summary.headline, details: summary.details,
        type: entry.type
      ) {
        Haptics.play(.light)
        onSelect(entry.snapshot)
      }
    case .payday(let change, let type):
      HistoryRow(
        id: item.id,
        title: String(
          localized: .settingsPayHistoryPaydayFrom(
            WageTimelineProcessor.formatDate(change.effectiveFromWindowStart, locale: .appLocale))),
        headline: PaydayText.change(change), details: [], type: type
      ) {
        Haptics.play(.light)
        onSelectPayday(change)
      }
    }
  }
}

/// What a wage entry's history row says.
private struct WageEntrySummary {
  let entry: WageTimelineEntry
  let currency: String

  /// The wage change leads. Without one, the first other change does, and the starting pay
  /// shows its wage.
  var headline: String {
    if let wageChange = entry.wageChange { return wageChange }
    if entry.snapshot.isBaseline {
      return PaySettingsSummary(currency: currency).hourlyWage(entry.snapshot)
    }
    return entry.otherChanges.first ?? String(localized: .settingsPayHistoryNoChanges)
  }

  var details: [String] {
    entry.wageChange == nil && !entry.snapshot.isBaseline
      ? Array(entry.otherChanges.dropFirst()) : entry.otherChanges
  }
}

private struct HistoryRow: View {
  @Environment(\.layoutDirection) private var layoutDirection
  let id: String
  let title: String
  let headline: String
  let details: [String]
  let type: WageTimelineEntry.EntryType
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: Spacing.sm) {
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          HStack(alignment: .firstTextBaseline, spacing: Spacing.xs) {
            Text(title)
              .font(.tidexLabel)
              .foregroundStyle(Color.tidexTextSecondary)
            Spacer(minLength: Spacing.xs)
            marker
          }

          Text(rtlAdjusted(headline))
            .font(type == .past ? .tidexBodyMedium : .tidexHeadline)
            .foregroundStyle(Color.tidexTextPrimary)
            .monospacedDigit()
            .fixedSize(horizontal: false, vertical: true)

          if !details.isEmpty {
            Text(details.map(rtlAdjusted).joined(separator: " · "))
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexTextSecondary)
              .fixedSize(horizontal: false, vertical: true)
          }
        }

        Image(systemName: "chevron.right")
          .font(.tidexCaption)
          .foregroundStyle(Color.tidexTextMuted)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("pay-history.period.\(id)")
  }

  @ViewBuilder
  private var marker: some View {
    switch type {
    case .current:
      markerText(.settingsPayHistoryCurrent, color: .tidexBlueText)
    case .future:
      markerText(.settingsPayHistoryScheduled, color: .tidexTextSecondary)
    case .past:
      EmptyView()
    }
  }

  private func markerText(_ title: LocalizedStringResource, color: Color) -> some View {
    Text(title)
      .font(.tidexFootnoteStrong)
      .foregroundStyle(color)
      .padding(.horizontal, Spacing.xs)
      .padding(.vertical, Spacing.micro)
      .background(color.opacity(0.12), in: Capsule())
  }

  /// Right-to-left languages read "old → new" from the right, so the values swap and the arrow
  /// turns, and the numbers stay left-to-right inside the sentence.
  private func rtlAdjusted(_ description: String) -> String {
    guard layoutDirection == .rightToLeft else { return description }
    for (separator, arrow) in [(" \u{2192} ", " \u{2190} "), ("\u{2192}", "\u{2190}")] {
      let parts = description.components(separatedBy: separator)
      guard parts.count == 2 else { continue }
      let left = parts[0].trimmingCharacters(in: .whitespacesAndNewlines)
      let right = parts[1].trimmingCharacters(in: .whitespacesAndNewlines)
      let prefix = String(
        left.prefix { character in
          let scalar = character.unicodeScalars.first?.value
          return
            !(character.isNumber || "%.,".contains(character) || scalar == 0x066B
            || scalar == 0x066C)
        })
      let oldValue = left.dropFirst(prefix.count).trimmingCharacters(in: .whitespacesAndNewlines)
      let ordered = oldValue.isEmpty ? "\(right)\(arrow)\(left)" : "\(right)\(arrow)\(oldValue)"
      return "\(prefix)\u{2066}\(ordered)\u{2069}"
    }
    return description
  }
}
