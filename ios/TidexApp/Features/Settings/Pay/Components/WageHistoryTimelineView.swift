import SwiftUI

struct AddPayChangeButton: View {
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Label(.settingsPayTimelineAddChange, systemImage: "plus")
        .font(.tidexButton)
        .foregroundStyle(Color.tidexTextOnBrand)
        .tidexActionLabel()
        .background(Color.tidexBlue, in: Capsule())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityIdentifier("pay-history.add-change")
    .accessibilityHint(Text(.settingsPayTimelineAddChangeHint))
  }
}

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
          .multilineTextAlignment(.center)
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
            WageTimelineProcessor.formatDate(change.firstWindowStart, locale: .appLocale))),
        headline: PaydayText.change(change), details: [], type: type
      ) {
        Haptics.play(.light)
        onSelectPayday(change)
      }
    }
  }
}

private struct WageEntrySummary {
  let entry: WageTimelineEntry
  let currency: String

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
          dateAndMarker

          Text(rtlAdjusted(headline))
            .font(type == .past ? .tidexBodyMedium : .tidexHeadline)
            .foregroundStyle(Color.tidexTextPrimary)
            .monospacedDigit()
            .fixedSize(horizontal: false, vertical: true)

          if !details.isEmpty {
            Text(details.map(rtlAdjusted).joined(separator: " · "))
              .font(.tidexFootnote)
              .monospacedDigit()
              .foregroundStyle(Color.tidexTextSecondary)
              .fixedSize(horizontal: false, vertical: true)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        Image(systemName: "chevron.forward")
          .font(.tidexCaption)
          .foregroundStyle(Color.tidexTextMuted)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("pay-history.period.\(id)")
  }

  private var dateAndMarker: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xs) {
        dateLabel
        Spacer(minLength: 0)
        marker
      }
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        dateLabel
        marker
      }
    }
  }

  private var dateLabel: some View {
    Text(title)
      .font(.tidexLabel)
      .monospacedDigit()
      .foregroundStyle(Color.tidexTextSecondary)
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
      .fixedSize(horizontal: false, vertical: true)
  }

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
