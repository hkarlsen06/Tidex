import SwiftUI

struct WageEditorTimingSection: View {
  enum Mode {
    case newChange(
      Set<WageSnapshotEditorSection>, firstTaxPayout: Date,
      laterTaxOverride: WageChangePlanner.TaxOverride?)
    case correction(Correction)
  }

  struct Correction {
    let entry: WageSnapshot
    let endDate: String?
    let shiftCount: Int
    let hasDateConflict: Bool
  }

  @Binding var date: Date
  let mode: Mode

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      switch mode {
      case .newChange(let sections, let firstTaxPayout, let laterTaxOverride):
        newChange(sections, firstTaxPayout: firstTaxPayout, laterTaxOverride: laterTaxOverride)
      case .correction(let correction):
        self.correction(correction)
      }
    }
    .monospacedDigit()
    .tidexContainerMargins()
  }

  @ViewBuilder
  private func newChange(
    _ sections: Set<WageSnapshotEditorSection>, firstTaxPayout: Date,
    laterTaxOverride: WageChangePlanner.TaxOverride?
  ) -> some View {
    label(.settingsPayEditorFromWhen)
    datePicker(label: .settingsPayEditorFromWhen)
    footnote(Self.newChangeHelp(sections, from: date, firstTaxPayout: firstTaxPayout))
    if let laterTaxOverride {
      Text(
        .settingsPayEditorTaxLaterChangeOverrides(
          Self.format(laterTaxOverride.start),
          Self.format(laterTaxOverride.payout.adjustedPayoutDate))
      )
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexWarning)
      .fixedSize(horizontal: false, vertical: true)
      .labelInset(CornerRadius.lg)
      .accessibilityIdentifier("pay-editor.tax-later-change")
    }
  }

  /// Work settings apply by shift date and tax by payout date, so a change with both says when each
  /// one starts.
  private static func newChangeHelp(
    _ sections: Set<WageSnapshotEditorSection>, from date: Date, firstTaxPayout: Date
  ) -> String {
    let changesTax = sections.contains(.tax)
    guard sections != [.tax] else {
      return String(
        localized: .settingsPayEditorTaxChangeFirstPayout(format(date), format(firstTaxPayout)))
    }
    let work = String(localized: .settingsPayEditorChangeHelp(format(date)))
    guard changesTax else { return work }
    return work + " "
      + String(localized: .settingsPayEditorTaxFirstPayout(format(firstTaxPayout)))
  }

  @ViewBuilder
  private func correction(_ correction: Correction) -> some View {
    if !correction.entry.isBaseline {
      label(.settingsPayEditorFromDateLabel)
      datePicker(label: .settingsPayEditorFromDateLabel)
      if correction.hasDateConflict {
        Text(.settingsPayEditorDateConflictHelp)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexError)
          .labelInset(CornerRadius.lg)
          .announcesToVoiceOver(String(localized: .settingsPayEditorDateConflictHelp))
      }
    }
    Text(impact(of: correction))
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextPrimary)
      .fixedSize(horizontal: false, vertical: true)
      .labelInset(CornerRadius.lg)
      .accessibilityIdentifier("pay-editor.correction-impact")
  }

  private func impact(of correction: Correction) -> String {
    // The shift count describes the change as saved, so a moved start says only what moves.
    if let saved = correction.entry.from_date, saved != date.toISODateString() {
      return String(localized: .settingsPayCorrectionMoved(Self.format(date), Self.format(saved)))
    }
    guard correction.shiftCount > 0 else {
      return String(localized: .settingsPayCorrectionNoShifts)
    }
    let shifts = String(localized: .commonShiftCount(correction.shiftCount))
    // Full month names, because a Norwegian short month ends in a period, as the sentence does.
    switch (correction.entry.from_date, correction.endDate) {
    case (let start?, let end?):
      return String(
        localized: .settingsPayCorrectionImpactRange(shifts, Self.format(start), Self.format(end)))
    case (let start?, nil):
      return String(localized: .settingsPayCorrectionImpactFrom(shifts, Self.format(start)))
    case (nil, let end?):
      return String(localized: .settingsPayCorrectionImpactUntil(shifts, Self.format(end)))
    case (nil, nil):
      return String(localized: .settingsPayCorrectionImpactAll(shifts))
    }
  }

  private static func format(_ isoDate: String) -> String {
    Date.fromISODateString(isoDate).map { format($0) } ?? isoDate
  }

  private static func format(_ date: Date) -> String {
    date.formatted(.dateTime.day().month(.wide).year().calendar(.gregorian))
  }

  private func label(_ title: LocalizedStringResource) -> some View {
    Text(title)
      .font(.tidexLabel)
      .foregroundStyle(Color.tidexTextSecondary)
      .labelInset(CornerRadius.lg)
      .accessibilityAddTraits(.isHeader)
  }

  private func datePicker(label: LocalizedStringResource) -> some View {
    DatePicker(selection: $date, displayedComponents: .date) {
      Text(label)
    }
    .labelsHidden()
    .datePickerStyle(.compact)
    .accessibilityIdentifier("pay-editor.date")
    .tint(.tidexBlueText)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func footnote(_ text: String) -> some View {
    Text(text)
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)
      .fixedSize(horizontal: false, vertical: true)
      .labelInset(CornerRadius.lg)
  }
}
