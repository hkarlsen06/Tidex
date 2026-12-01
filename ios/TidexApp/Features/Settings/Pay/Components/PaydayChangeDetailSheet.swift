import SwiftUI

/// One recorded payday change: the pay periods it moves and their first payout on the new day.
struct PaydayChangeDetailSheet: View {
  let change: PaydayTimeline.Change
  /// The schedule with this change, for its first payout.
  let schedule: PayoutSchedule
  /// Last work day this change covers. Nil when no later change follows it.
  let through: String?
  let onRemove: () async -> Void
  let onClose: () -> Void

  @State private var isConfirmingRemoval = false

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          overview
          removeButton
        }
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.lg)
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(String(localized: .settingsPayPaydayDetailTitle))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(String(localized: .commonDone), action: onClose)
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private var overview: some View {
    PaySettingsSection(title: nil) {
      PaySettingsSummaryRow(
        title: .settingsPayCurrentPayday, value: PaydayText.days(change))
      PaySettingsRowDivider()
      PaySettingsSummaryRow(
        title: .settingsPayEntryPeriod,
        value: PaydayText.range(from: change.effectiveFromWindowStart, through: through))
      if let first = schedule.window(containing: change.effectiveFromWindowStart) {
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: .settingsPayPaydayFirstPayout,
          value: first.adjustedPayoutDate.formatted(
            .dateTime.day().month(.wide).year().calendar(.gregorian)))
      }
    }
  }

  private var removeButton: some View {
    Button(role: .destructive) {
      isConfirmingRemoval = true
    } label: {
      Label(.settingsPayPaydayRemove, systemImage: "trash")
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexError)
        .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("pay-history.payday.remove")
    .confirmationDialog(
      String(localized: .settingsPayPaydayRemoveConfirmTitle),
      isPresented: $isConfirmingRemoval,
      titleVisibility: .visible
    ) {
      Button(role: .destructive) {
        Task { await onRemove() }
      } label: {
        Text(.settingsPayPaydayRemove)
      }
      Button(role: .cancel) {
      } label: {
        Text(.commonCancel)
      }
    } message: {
      Text(.settingsPayPaydayRemoveConfirmMessage)
    }
  }
}
