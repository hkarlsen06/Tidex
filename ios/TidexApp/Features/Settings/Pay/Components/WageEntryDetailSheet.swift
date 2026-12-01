import SwiftUI

/// One saved wage entry, read-only: its dates, what it changed and every setting it holds.
/// Correcting or deleting it are secondary actions, because both recalculate past pay.
struct WageEntryDetailSheet: View {
  let entry: WageTimelineEntry
  let currency: String
  let shiftCount: Int
  let onCorrect: () -> Void
  let onDelete: () -> Void
  let onClose: () -> Void

  private var summary: PaySettingsSummary { PaySettingsSummary(currency: currency) }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          overview
          changes
          settings
          actions
        }
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.lg)
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(entry.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(String(localized: .commonDone), action: onClose)
        }
      }
    }
  }

  private var overview: some View {
    PaySettingsSection(title: nil) {
      PaySettingsSummaryRow(title: .settingsPayEntryPeriod, value: entry.dateRange)
      PaySettingsRowDivider()
      PaySettingsSummaryRow(
        title: .settingsPayEntryShifts,
        value: String(localized: .commonShiftCount(shiftCount)))
    }
  }

  @ViewBuilder
  private var changes: some View {
    if !entry.changes.isEmpty {
      PaySettingsSection(title: .settingsPayEntryChanges) {
        ForEach(Array(entry.changes.enumerated()), id: \.offset) { index, change in
          if index > 0 { PaySettingsRowDivider() }
          Text(change.description)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextPrimary)
            .monospacedDigit()
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Spacing.md)
            .padding(.vertical, Spacing.sm)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
      }
    }
  }

  private var settings: some View {
    let snapshot = entry.snapshot
    return PaySettingsSection(title: .settingsPayEntrySettings) {
      PaySettingsSummaryRow(
        title: .settingsPayReviewHourlyWage, value: summary.hourlyWage(snapshot),
        subtitle: summary.wageSource(snapshot))
      PaySettingsRowDivider()
      PaySettingsSummaryRow(
        title: .settingsPayEditorSupplementsTitle, value: summary.supplements(snapshot))
      PaySettingsRowDivider()
      PaySettingsSummaryRow(
        title: .settingsPayEditorOvertimeTitle, value: summary.overtime(snapshot))
      PaySettingsRowDivider()
      PaySettingsSummaryRow(title: .settingsPayEditorTaxTitle, value: summary.tax(snapshot))
      PaySettingsRowDivider()
      PaySettingsSummaryRow(title: .settingsPayEditorBreakTitle, value: summary.breaks(snapshot))
    }
  }

  private var actions: some View {
    VStack(spacing: Spacing.xs) {
      Button(action: onCorrect) {
        Label(.settingsPayEntryCorrect, systemImage: "pencil")
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexBlueText)
          .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
          .background(Color.tidexSurfacePrimary, in: Capsule())
          .contentShape(Capsule())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("pay-history.entry.correct")

      if !entry.snapshot.isBaseline {
        Button(role: .destructive, action: onDelete) {
          Label(.settingsPayEditorDelete, systemImage: "trash")
            .font(.tidexBodyMedium)
            .foregroundStyle(Color.tidexError)
            .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pay-history.entry.delete")
      }

      Text(.settingsPayEditorEditImpact)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Spacing.md)
    }
  }
}
