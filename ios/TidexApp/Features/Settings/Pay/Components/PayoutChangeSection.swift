import SwiftUI

/// The new payday and pay period, and the first pay period they apply to.
struct PayoutChangeSection: View {
  @Binding var draft: PayoutChangeDraft
  @State private var showsEarlier = false

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.lg) {
      if draft.showsPayday {
        PaySettingsSection(title: .settingsPayPaydayNewDay) {
          DayOfMonthGrid(selection: $draft.payday.newDay, label: PaydayText.everyMonth)
        }
      }
      if draft.changesPeriod {
        PayPeriodEditor(period: $draft.period, payrollDay: draft.payday.newDay)
      }
      windows
      ForEach(draft.showsPayday ? draft.payday.payoutGaps : [], id: \.month) { gap in
        PayoutGapPreview(gap: gap)
      }
      if draft.exceedsHistoryLimit {
        PayEditorErrorBanner(
          message: String(localized: .settingsPayPaydayLimit(PaydayChange.historyLimit)))
      }
    }
    .onAppear {
      showsEarlier = draft.earlierWindows.contains { $0.start == draft.payday.windowStart }
    }
  }

  @ViewBuilder
  private var windows: some View {
    PaySettingsSection(title: .settingsPayPaydayStartsWith, footer: showsEarlier ? nil : footer) {
      ForEach(draft.upcomingWindows, id: \.start) { window in
        if window.start != draft.upcomingWindows.first?.start { PaySettingsRowDivider() }
        row(window)
      }
      if !showsEarlier, !draft.earlierWindows.isEmpty {
        PaySettingsRowDivider()
        Button {
          showsEarlier = true
        } label: {
          HStack {
            Text(.settingsPayPayoutEarlierPeriods)
              .font(.tidexBody)
              .foregroundStyle(Color.tidexBlueText)
            Spacer()
            Image(systemName: "chevron.down")
              .font(.tidexCaption)
              .foregroundStyle(Color.tidexTextMuted)
              .accessibilityHidden(true)
          }
          .padding(.horizontal, Spacing.md)
          .frame(maxWidth: .infinity, minHeight: 52)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("payday-editor.show-earlier")
      }
    }
    if showsEarlier {
      PaySettingsSection(title: .settingsPayPayoutEarlierPeriods, footer: footer) {
        ForEach(draft.earlierWindows, id: \.start) { window in
          if window.start != draft.earlierWindows.first?.start { PaySettingsRowDivider() }
          row(window)
        }
      }
    }
  }

  private func row(_ window: PayWindow) -> some View {
    PayChoiceRow(
      title: PaydayText.work(window),
      subtitle: String(localized: .settingsPayCurrentPaidOn(PaydayText.date(draft.paid(window)))),
      isSelected: draft.payday.windowStart == window.start
    ) {
      draft.payday.windowStart = window.start
    }
    .accessibilityIdentifier("payday-editor.window.\(window.start)")
  }

  private var footer: Text {
    if draft.showsPayday, !draft.payday.replacedChanges.isEmpty {
      return Text(
        verbatim: String(localized: .settingsPayPayoutChangeHelp) + " "
          + String(localized: .settingsPayPaydayReplacesLater))
    }
    return Text(.settingsPayPayoutChangeHelp)
  }
}

/// A payday change that moves a payout into the month before or after shows both payouts.
struct PayoutGapPreview: View {
  let gap: PaydayChangeDraft.PayoutGap

  var body: some View {
    let month = PaydayText.month(gap.month)
    let title: LocalizedStringResource =
      switch gap.kind {
      case .twoPayouts: .settingsPayPaydayTwoPayouts(month)
      case .noPayout: .settingsPayPaydayNoPayout(month)
      }
    return PaySettingsSection(title: title) {
      ForEach([gap.lastBefore, gap.firstAfter], id: \.start) { window in
        if window != gap.lastBefore { PaySettingsRowDivider() }
        VStack(alignment: .leading, spacing: Spacing.micro) {
          Text(PaydayText.work(window))
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextPrimary)
          Text(.settingsPayCurrentPaidOn(PaydayText.date(window)))
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.xs)
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
        .accessibilityElement(children: .combine)
      }
    }
    .accessibilityIdentifier("payday-editor.gap")
  }
}
