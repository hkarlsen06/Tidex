import Foundation

/// Prices shifts the user has not saved yet beside the saved ones with the payroll engine, so overtime, dated
/// supplements and overlaps count in the preview as they will once the shifts are saved.
struct DraftShiftPricing {
  /// What each drafted shift on the displayed calendar would pay.
  let earningsByDate: [String: CalendarEarningsData]
  /// The displayed month's total with the drafts in it, and what they add.
  let totals: CalendarHeaderTotals

  /// The shifts to add: one per chosen date, or a repeating pattern.
  enum Draft {
    case none
    case shifts([ShiftRow])
    case pattern(RecurringShiftRow)
  }

  private static let draftId = "draft-shift"

  static func draftShift(
    date: String, startTime: String, endTime: String, jobId: String?,
    supplements: CustomSupplementsData? = nil
  ) -> ShiftRow {
    ShiftRow(
      id: "\(draftId)-\(date)", user_id: nil, job_id: jobId, shift_date: date,
      start_time: startTime, end_time: endTime, custom_supplements: supplements)
  }

  static func draftPattern(
    startTime: String, endTime: String, jobId: String, repeatInterval: Int,
    selectedDays: SelectedDays, endCondition: EndCondition?
  ) -> RecurringShiftRow {
    RecurringShiftRow(
      id: draftId, user_id: "", job_id: jobId, start_time: startTime, end_time: endTime,
      repeat_interval_weeks: repeatInterval, selected_days: selectedDays,
      end_condition: endCondition, exclusions: nil, date_specific_pause_windows: nil,
      date_specific_supplements: nil)
  }

  /// `shifts` must reach a full week past the displayed calendar, as
  /// `PayrollReadWindow.expandedForOvertime` does, or weekly overtime is counted short.
  static func compute(
    year: Int,
    month: Int,
    shifts: [ShiftRow],
    recurring: [RecurringShiftRow],
    draft: Draft,
    snapshots: [WageSnapshot],
    jobs: [Job],
    settings: UserSettings?
  ) -> Self {
    let range = Date.visibleCalendarRange(year: year, month: month)
    func price(_ shifts: [ShiftRow], _ recurring: [RecurringShiftRow]) -> [ShiftWithComputations] {
      PayrollEngine.computeShiftsForMonth(
        .init(
          year: year, month: month, shifts: shifts, recurring: recurring, snapshots: snapshots,
          settings: settings, visibleRange: range, jobs: jobs))
    }
    let monthPrefix = String(format: "%04d-%02d-", year, month)
    func total(_ priced: [ShiftWithComputations]) -> (amount: Double, afterTax: Bool) {
      let counted = ConflictExclusion.partition(shifts: priced).includedShifts
        .filter { $0.shiftDate.hasPrefix(monthPrefix) }
      return (
        counted.reduce(0) { $0 + ($1.taxEnabled ? $1.netPay : $1.grossPay) },
        counted.contains(where: \.taxEnabled)
      )
    }

    let saved = total(price(shifts, recurring))
    let priced: [ShiftWithComputations]
    switch draft {
    case .none:
      return Self(
        earningsByDate: [:],
        totals: CalendarHeaderTotals(
          primary: saved.amount, secondary: nil, primaryIsAfterTax: saved.afterTax))

    case .shifts(let rows):
      priced = price(shifts + rows, recurring)

    case .pattern(let row):
      priced = price(shifts, recurring + [row])
    }

    let withDraft = total(priced)
    let added = withDraft.amount - saved.amount
    let drafted = priced.filter {
      $0.id.hasPrefix(draftId) || $0.shift.recurring_id == draftId
    }
    return Self(
      earningsByDate: Dictionary(
        drafted.map { shift in
          (
            shift.shiftDate,
            CalendarEarningsData(
              net: shift.taxEnabled ? shift.netPay : shift.grossPay, gross: shift.grossPay,
              hasTaxEnabled: shift.taxEnabled)
          )
        }, uniquingKeysWith: { first, _ in first }),
      totals: CalendarHeaderTotals(
        primary: withDraft.amount, secondary: added > 0 ? added : nil,
        primaryIsAfterTax: withDraft.afterTax)
    )
  }
}
