import SwiftUI

struct PaydayChangeDetailSheet: View {
  let change: PaydayTimeline.Change
  let schedule: PayoutSchedule
  let through: String?
  let onEdit: () -> Void
  let onRemove: () async -> Void
  let onClose: () -> Void

  @State private var isConfirmingRemoval = false

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.lg) {
          overview
          VStack(spacing: Spacing.xs) {
            editButton
            removeButton
          }
        }
        .contentMargins(for: .container, edges: .horizontal)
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
        value: PaydayText.range(from: change.firstWindowStart, through: through))
      if let first = schedule.window(containing: change.firstWindowStart) {
        PaySettingsRowDivider()
        PaySettingsSummaryRow(
          title: .settingsPayPaydayFirstPayout,
          value: first.adjustedPayoutDate.formatted(
            .dateTime.day().month(.wide).year().calendar(.gregorian)))
      }
    }
  }

  private var editButton: some View {
    Button(action: onEdit) {
      Label(.settingsPayEntryCorrect, systemImage: "pencil")
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexBlueText)
        .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
        .background(Color.tidexSurfacePrimary, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("pay-history.payday.edit")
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
