import SwiftUI

/// A sheet showing all shifts for a specific day
/// Displayed when tapping a calendar day cell
struct DayShiftsSheet: View {
  let dateISO: String
  let shifts: [ShiftWithComputations]
  let onShiftTapped: (ShiftWithComputations) -> Void
  @Binding var measuredContentHeight: CGFloat
  var excludedFromTotalIds: Set<String> = []

  @Environment(\.userCurrency) private var currency
  @Environment(\.layoutDirection) private var layoutDirection
  @Environment(\.dismiss) private var dismiss
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  // MARK: - Computed Properties

  private var formattedDate: String {
    guard let date = Date.fromISODateString(dateISO) else {
      return dateISO
    }

    return date.formatted(
      .dateTime.weekday(.wide).day().month(.wide).locale(.appLocale)
    ).sentenceCased()
  }

  private var totalEarnings: Double {
    shifts.reduce(0) { total, shift in
      // Skip shifts excluded from totals
      guard !excludedFromTotalIds.contains(shift.id) else { return total }
      return total + (shift.taxEnabled ? shift.netPay : shift.grossPay)
    }
  }

  private var totalHours: Double {
    shifts.reduce(0) { total, shift in
      // Skip shifts excluded from totals
      guard !excludedFromTotalIds.contains(shift.id) else { return total }
      return total + shift.paidHours
    }
  }

  // MARK: - Body

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.md) {
          // Summary header
          summaryHeader

          // Shift cards
          VStack(spacing: Spacing.sm) {
            ForEach(shifts) { shift in
              shiftCard(shift)
            }
          }
        }
        .padding(.vertical, Spacing.mlg)
        .tidexContainerMargins()
        .measureSheetContentHeight { measuredContentHeight = $0 }
      }
      .background(Color.tidexBackground)
      .navigationTitle(formattedDate)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button(String(localized: .commonDone)) {
            dismiss()
          }
          .font(.tidexButton)
          .foregroundStyle(Color.tidexBlueText)
        }
      }
    }
  }

  // MARK: - Summary Header

  private var summaryHeader: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.md))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    return layout {
      summaryValue(.shiftsDaySheetHours, value: formattedHours(totalHours))
      if !dynamicTypeSize.isAccessibilitySize {
        Rectangle()
          .fill(Color.tidexSeparator)
          .frame(width: 1, height: 40)
          .accessibilityHidden(true)
      }
      summaryValue(.shiftsDaySheetEarnings, value: formatCurrency(totalEarnings))
      if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 0) }

      // Shift count badge
      Text("\(shifts.count)")
        .font(.tidexLabelStrong)
        .accessibilityLabel(Text(.commonShiftCount(shifts.count)))
        .foregroundStyle(Color.tidexBlueText)
        .padding(.horizontal, Spacing.sm)
        .padding(.vertical, Spacing.xxxs)
        .background(
          Capsule()
            .fill(Color.tidexBlue.opacity(0.1))
        )
    }
    .monospacedDigit()
    .padding(Spacing.md)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.xxl)
        .fill(Color.tidexSurfaceSecondary)
    )
  }

  private func summaryValue(_ title: LocalizedStringResource, value: String) -> some View {
    VStack(
      alignment: dynamicTypeSize.isAccessibilitySize ? .leading : .center, spacing: Spacing.xxs
    ) {
      Text(value)
        .font(.tidexLargeTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(dynamicTypeSize.isAccessibilitySize ? nil : 1)
        .minimumScaleFactor(0.75)
      Text(title)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .accessibilityElement(children: .combine)
  }

  // MARK: - Shift Card

  @ViewBuilder
  private func shiftCard(_ shift: ShiftWithComputations) -> some View {
    Button {
      onShiftTapped(shift)
    } label: {
      HStack(spacing: Spacing.sm) {
        TidexValueRow {
          VStack(alignment: .leading, spacing: Spacing.micro) {
            Text(formatTimeRange(shift))
              .font(.tidexBodyMedium)
              .foregroundStyle(Color.tidexTextPrimary)
              .environment(\.layoutDirection, .leftToRight)

            Text(formattedHours(shift.paidHours))
              .font(.tidexSubheadline)
              .foregroundStyle(Color.tidexTextSecondary)
          }
        } value: {
          shiftAmount(shift)
        }
        Image(systemName: "chevron.forward")
          .accessibilityHidden(true)
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexTextMuted)
      }
      .padding(Spacing.md)
      .background(
        RoundedRectangle(cornerRadius: CornerRadius.xxl)
          .fill(Color.tidexSurfacePrimary)
      )
    }
    .buttonStyle(TidexPressStyle())
  }

  private func shiftAmount(_ shift: ShiftWithComputations) -> some View {
    VStack(
      alignment: dynamicTypeSize.isAccessibilitySize ? .leading : .trailing, spacing: Spacing.micro
    ) {
      let displayAmount = shift.taxEnabled ? shift.netPay : shift.grossPay
      Text(formatCurrency(displayAmount))
        .font(.tidexHeadline)
        .foregroundStyle(Color.tidexTextPrimary)
      if shift.taxEnabled, shift.taxAmount > 0 {
        Text("−\(formatCurrency(shift.taxAmount))")
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
      }
    }
  }

  // MARK: - Formatting

  private func formatTimeRange(_ shift: ShiftWithComputations) -> String {
    ShiftCardFormatter.localizedTimeRange(
      start: shift.startTime,
      end: shift.endTime,
      locale: Locale.appLocale,
      separator: " – "
    )
  }

  private func formattedHours(_ hours: Double) -> String {
    hours.formatted(.number.precision(.fractionLength(2)).locale(.appLocale))
  }

  private func formatCurrency(_ amount: Double) -> String {
    CurrencyConfig.format(amount, currency: currency)
  }
}

// MARK: - Preview

#Preview {
  DayShiftsSheet(
    dateISO: "2025-01-17",
    shifts: [
      ShiftWithComputations(
        shift: ShiftRow(
          id: "1",
          user_id: "user-1",
          shift_date: "2025-01-17",
          start_time: "08:00",
          end_time: "12:00",
          custom_supplements: nil
        ),
        computed: ShiftComputed(
          id: "1",
          durationHours: 4.0,
          paidHours: 3.75,
          basePay: 750,
          supplementPay: 50,
          gross: 800,
          wagePeriods: [],
          originalWagePeriods: [],
          breakAudit: BreakAudit(
            method: .proportional, thresholdHours: 5.0, deductedHours: 0.25, notes: [])
        ),
        taxEnabled: false,
        taxPercentage: 0
      ),
      ShiftWithComputations(
        shift: ShiftRow(
          id: "2",
          user_id: "user-1",
          shift_date: "2025-01-17",
          start_time: "14:00",
          end_time: "22:00",
          custom_supplements: nil
        ),
        computed: ShiftComputed(
          id: "2",
          durationHours: 8.0,
          paidHours: 7.5,
          basePay: 1_500,
          supplementPay: 200,
          gross: 1_700,
          wagePeriods: [],
          originalWagePeriods: [],
          breakAudit: BreakAudit(
            method: .proportional, thresholdHours: 5.0, deductedHours: 0.5, notes: [])
        ),
        taxEnabled: true,
        taxPercentage: 30
      ),
    ],
    onShiftTapped: { shift in
      print("Tapped shift: \(shift.id)")
    },
    measuredContentHeight: .constant(
      ContentSizedSheetMetrics.estimatedCardListContentHeight(
        cardCount: 2,
        includesSummaryHeader: true
      )
    )
  )
}
