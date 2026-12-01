import SwiftUI

/// The top of the pay editor. It says when an edit applies, and whether it is new pay terms
/// from a date or a fix to a saved entry.
struct WageEditorTimingSection: View {
  /// The section a new change edits. Nil when the user corrects an entry from its detail.
  let changedSection: WageSnapshotEditorSection?
  @Binding var date: Date
  @Binding var isFixingMistake: Bool
  /// The saved entry a fix or correction rewrites.
  let correctedEntry: CorrectedEntry?
  let hasDateConflict: Bool

  struct CorrectedEntry {
    let isBaseline: Bool
    let range: String
    let shiftCount: Int
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      if let changedSection, !isFixingMistake {
        newChange(changedSection)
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
        ? String(localized: .settingsPayEditorTaxChangeHelp(formattedDate))
        : String(localized: .settingsPayEditorChangeHelp(formattedDate)))
    if correctedEntry != nil {
      Button(String(localized: .settingsPayEditorFixMistake)) {
        isFixingMistake = true
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .frame(minHeight: 44)
      .accessibilityIdentifier("pay-editor.fix-mistake")
    }
  }

  @ViewBuilder
  private var correction: some View {
    if changedSection != nil {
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
        if changedSection != nil {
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

    if changedSection != nil {
      Button(String(localized: .settingsPayEditorNewChangeInstead)) {
        isFixingMistake = false
      }
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexBlueText)
      .frame(minHeight: 44)
    }
  }

  private var formattedDate: String {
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
