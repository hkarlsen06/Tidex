import SwiftUI

struct WageEditorTimingSection: View {
  @Binding var timing: WageEditorTiming
  @Binding var date: Date
  let correctedEntry: CorrectedEntry?
  let hasDateConflict: Bool
  let firstTaxPayout: Date
  var laterTaxOverride: WageChangePlanner.TaxOverride?

  struct CorrectedEntry {
    let isBaseline: Bool
    let range: String
    let shiftCount: Int
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      if case .newChange(let section) = timing {
        newChange(section)
      } else {
        correction
      }
    }
    .padding(.horizontal)
  }

  @ViewBuilder
  private func newChange(_ section: WageSnapshotEditorSection) -> some View {
    label(.settingsPayEditorFromWhen)
    datePicker(label: .settingsPayEditorFromWhen)
    footnote(
      section == .tax
        ? String(
          localized: .settingsPayEditorTaxChangeFirstPayout(
            formattedDate, Self.format(firstTaxPayout)))
        : String(localized: .settingsPayEditorChangeHelp(formattedDate)))
    if let laterTaxOverride {
      Text(
        .settingsPayEditorTaxLaterChangeOverrides(
          Self.format(laterTaxOverride.start),
          Self.format(laterTaxOverride.payout.adjustedPayoutDate))
      )
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexWarning)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityIdentifier("pay-editor.tax-later-change")
    }
    if correctedEntry != nil {
      Button(String(localized: .settingsPayEditorFixMistake)) {
        timing = .fixingMistake(section)
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .frame(minHeight: 44)
      .accessibilityIdentifier("pay-editor.fix-mistake")
    }
  }

  @ViewBuilder
  private var correction: some View {
    if timing.section != nil {
      label(.settingsPayEditorFixMistake)
    } else if correctedEntry?.isBaseline == true {
      label(.settingsPayEditorFromDateLabel)
      Label {
        Text(.settingsPayEditorBaselineIndicator)
      } icon: {
        Image(systemName: "clock.arrow.circlepath")
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextPrimary)
      footnote(String(localized: .settingsPayEditorBaselineHelp))
    } else {
      label(.settingsPayEditorFromDateLabel)
      datePicker(label: .settingsPayEditorFromDateLabel)
      if hasDateConflict {
        Text(.settingsPayEditorDateConflictHelp)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexError)
          .announcesToVoiceOver(String(localized: .settingsPayEditorDateConflictHelp))
      }
    }

    if let correctedEntry {
      VStack(spacing: 0) {
        if timing.section != nil {
          PaySettingsRow(title: .settingsPayEntryPeriod) {
            Text(correctedEntry.range).foregroundStyle(Color.tidexTextSecondary)
          }
          PaySettingsRowDivider()
        }
        PaySettingsRow(title: .settingsPayEditorRecalculates) {
          Text(.commonShiftCount(correctedEntry.shiftCount))
            .foregroundStyle(Color.tidexTextSecondary)
        }
      }
      .font(.tidexBody)
      .background(Color.tidexSurfacePrimary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
    }

    footnote(String(localized: .settingsPayEditorEditImpact))

    if case .fixingMistake(let section) = timing {
      Button(String(localized: .settingsPayEditorNewChangeInstead)) {
        timing = .newChange(section)
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .frame(minHeight: 44)
    }
  }

  private var formattedDate: String { Self.format(date) }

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
      .accessibilityAddTraits(.isHeader)
  }

  private func datePicker(label: LocalizedStringResource) -> some View {
    DatePicker(selection: $date, displayedComponents: .date) {
      Text(label)
    }
    .labelsHidden()
    .datePickerStyle(.compact)
    .accessibilityLabel(Text(label))
    .accessibilityIdentifier("pay-editor.date")
    .tint(.tidexBlueText)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func footnote(_ text: String) -> some View {
    Text(text)
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)
      .fixedSize(horizontal: false, vertical: true)
  }
}
