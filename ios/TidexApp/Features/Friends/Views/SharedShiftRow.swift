import SwiftUI

/// A row displaying a shared shift (read-only, may have hidden earnings)
struct SharedShiftRow: View {
  let shift: ShiftWithComputations
  let isToday: Bool
  let showEarnings: Bool
  let currency: String

  @Environment(\.layoutDirection) private var layoutDirection

  private var dateParts: ShiftCardDateParts {
    ShiftCardFormatter.dateParts(for: shift.shiftDate)
  }

  // MARK: - Body

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) {
        dateAndTime
        Spacer(minLength: 0)
        earnings(alignment: .trailing)
      }

      VStack(alignment: .leading, spacing: Spacing.xs) {
        dateAndTime
        earnings(alignment: .leading)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .leading)
    .monospacedDigit()
    .padding(Spacing.md)
    .accessibilityElement(children: .combine)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.card)
        .fill(Color.tidexSurfacePrimary)
    )
    .overlay(
      RoundedRectangle(cornerRadius: CornerRadius.card)
        .strokeBorder(
          isToday ? Color.tidexBlue : Color.clear,
          lineWidth: isToday ? 2 : 0
        )
    )
  }

  private var dateAndTime: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      HStack(spacing: Spacing.xxs) {
        Text(dateParts.weekday)
          .foregroundStyle(Color.tidexTextPrimary)
        Text("·")
          .accessibilityHidden(true)
        Text(dateParts.dayMonth)
      }
      .font(.tidexBodyMedium)
      .foregroundStyle(Color.tidexTextMuted)

      timeRangeLabel
        .environment(\.layoutDirection, .leftToRight)
    }
  }

  @ViewBuilder
  private func earnings(alignment: HorizontalAlignment) -> some View {
    if showEarnings {
      VStack(alignment: alignment, spacing: Spacing.micro) {
        let displayAmount = shift.taxEnabled ? shift.netPay : shift.grossPay
        Text(formatCurrency(displayAmount))
          .font(.tidexTitle)
          .tracking(-0.5)
          .foregroundStyle(Color.tidexTextPrimary)
        if shift.taxEnabled, shift.taxAmount > 0 {
          Text(
            verbatim: "\(formatPlainAmount(shift.grossPay)) − \(formatPlainAmount(shift.taxAmount))"
          )
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
        }
      }
    } else {
      hiddenEarningsIndicator
    }
  }

  private var hiddenEarningsIndicator: some View {
    HStack(spacing: Spacing.xxxs) {
      Image(systemName: "eye.slash.fill")
        .font(.tidexSubheadline)
        .accessibilityHidden(true)
      Text(.sharingHidden)
        .font(.tidexLabel)
    }
    .foregroundStyle(Color.tidexTextMuted)
  }

  // MARK: - Formatting

  private func formatCurrency(_ amount: Double) -> String {
    CurrencyConfig.format(amount, currency: currency)
  }

  private func formatPlainAmount(_ amount: Double) -> String {
    CurrencyConfig.formatPlain(amount)
  }

  private var isRTL: Bool {
    layoutDirection == .rightToLeft
  }

  private var timeRangeText: String {
    ShiftCardFormatter.localizedTimeRange(
      start: shift.startTime,
      end: shift.endTime,
      locale: Locale.appLocale
    )
  }

  private var timeRangeLabel: some View {
    HStack(spacing: Spacing.xxs) {
      if isRTL {
        timeRangeTextLabel
        clockIcon
      } else {
        clockIcon
        timeRangeTextLabel
      }
    }
  }

  private var timeRangeTextLabel: some View {
    Text(timeRangeText)
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextPrimary)
  }

  private var clockIcon: some View {
    Image(systemName: "clock")
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextMuted)
      .accessibilityHidden(true)
  }

}

private func previewShift(
  id: String,
  date: String,
  times: (start: String, end: String),
  paidHours: Double,
  supplementPay: Double
) -> ShiftWithComputations {
  let basePay = paidHours * 200
  return ShiftWithComputations(
    shift: ShiftRow(
      id: id,
      user_id: "owner",
      shift_date: date,
      start_time: times.start,
      end_time: times.end,
      custom_supplements: nil
    ),
    computed: ShiftComputed(
      id: id,
      durationHours: 8,
      paidHours: paidHours,
      basePay: basePay,
      supplementPay: supplementPay,
      gross: basePay + supplementPay,
      wagePeriods: [],
      originalWagePeriods: [],
      breakAudit: BreakAudit(method: .none, thresholdHours: 0, deductedHours: 0, notes: [])
    ),
    taxEnabled: false,
    taxPercentage: 0
  )
}

#Preview {
  VStack(spacing: Spacing.sm) {
    // With earnings visible
    SharedShiftRow(
      shift: previewShift(
        id: "1", date: "2025-01-18", times: ("09:00", "17:00"), paidHours: 7.5, supplementPay: 200),
      isToday: true,
      showEarnings: true,
      currency: "kr"
    )

    // With earnings hidden
    SharedShiftRow(
      shift: previewShift(
        id: "2", date: "2025-01-19", times: ("08:00", "16:00"), paidHours: 8, supplementPay: 0),
      isToday: false,
      showEarnings: false,
      currency: "kr"
    )
  }
  .padding()
  .background(Color.tidexBackground)
  .environment(\.userCurrency, "kr")
}
