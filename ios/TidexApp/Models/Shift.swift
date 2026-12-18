import Foundation

// MARK: - Shift Row

/// Raw shift data from user_shifts table
struct ShiftRow: Codable, Identifiable, Equatable {
  let id: String
  let user_id: String?
  /// Job that owns this shift (nullable during rollout compatibility)
  let job_id: String?
  /// Shift date in ISO format (YYYY-MM-DD)
  let shift_date: String
  /// Start time (HH:mm)
  let start_time: String
  /// End time (HH:mm) - can be less than start_time for cross-midnight shifts
  let end_time: String
  /// Private note for this shift
  let note: String?
  /// Shift-specific custom pause windows
  let custom_pause_windows: CustomPauseWindows?
  /// Shift-specific custom supplements
  let custom_supplements: CustomSupplementsData?
  /// When the shift was created
  let created_at: String?
  /// When the shift was last updated (from server)
  let updated_at: Date?

  // Virtual shift metadata (not in database, set programmatically)
  /// Links to recurring_shifts if this is a virtual shift
  var recurring_id: String?
  /// Which weekday anchor (0-6) generated this virtual shift
  var recurring_anchor_weekday: Int?

  /// Whether this shift is from a recurring pattern
  var isVirtual: Bool {
    recurring_id != nil
  }

  enum CodingKeys: String, CodingKey {
    case id
    case user_id
    case job_id
    case shift_date
    case start_time
    case end_time
    case note
    case custom_pause_windows
    case custom_supplements
    case created_at
    case updated_at
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    id = try container.decode(String.self, forKey: .id)
    user_id = try container.decodeIfPresent(String.self, forKey: .user_id)
    job_id = try container.decodeIfPresent(String.self, forKey: .job_id)
    shift_date = try container.decode(String.self, forKey: .shift_date)
    start_time = try container.decode(String.self, forKey: .start_time)
    end_time = try container.decode(String.self, forKey: .end_time)
    note = ShiftNoteSupport.normalize(try container.decodeIfPresent(String.self, forKey: .note))
    custom_pause_windows = PauseWindowSupport.normalize(
      try container.decodeIfPresent(CustomPauseWindows.self, forKey: .custom_pause_windows))
    custom_supplements = try container.decodeIfPresent(
      CustomSupplementsData.self, forKey: .custom_supplements)
    created_at = try container.decodeIfPresent(String.self, forKey: .created_at)
    updated_at = try container.decodeIfPresent(Date.self, forKey: .updated_at)
    recurring_id = nil
    recurring_anchor_weekday = nil
  }

  init(
    id: String,
    user_id: String?,
    job_id: String? = nil,
    shift_date: String,
    start_time: String,
    end_time: String,
    note: String? = nil,
    custom_pause_windows: CustomPauseWindows? = nil,
    custom_supplements: CustomSupplementsData?,
    created_at: String? = nil,
    updated_at: Date? = nil,
    recurring_id: String? = nil,
    recurring_anchor_weekday: Int? = nil
  ) {
    self.id = id
    self.user_id = user_id
    self.job_id = job_id
    self.shift_date = shift_date
    self.start_time = start_time
    self.end_time = end_time
    self.note = ShiftNoteSupport.normalize(note)
    self.custom_pause_windows = PauseWindowSupport.normalize(custom_pause_windows)
    self.custom_supplements = custom_supplements
    self.created_at = created_at
    self.updated_at = updated_at
    self.recurring_id = recurring_id
    self.recurring_anchor_weekday = recurring_anchor_weekday
  }
}

// MARK: - Shift Computed

/// Computed payroll results for a shift
struct ShiftComputed: Equatable {
  let id: String
  /// Raw duration in hours (before break deduction)
  let durationHours: Double
  /// Paid hours (after break deduction)
  let paidHours: Double
  /// Base pay in NOK
  let basePay: Double
  /// Supplement pay in NOK
  let supplementPay: Double
  /// Gross pay in NOK (base + supplement)
  let gross: Double
  /// Wage periods after break deduction
  let wagePeriods: [WagePeriod]
  /// Wage periods before break deduction (for display)
  let originalWagePeriods: [WagePeriod]
  /// Break deduction audit trail
  let breakAudit: BreakAudit
  /// Whether overtime supplements were applied to this shift
  var overtimeApplied: Bool = false
  /// Paid minutes calculated as overtime
  var overtimeMinutes: Double = 0
  /// Gross before weekly overtime. Conflict exclusion ranks by this so overtime cannot flip the kept shift.
  var preOvertimeGross: Double?

  /// Preserve explicit overtime intervals, including shifts spanning the weekly reset.
  /// Older shared payloads only supply a total, so retain their trailing-hours fallback.
  var classifiedWagePeriods: [WagePeriod] {
    guard overtimeApplied, overtimeMinutes > 0,
      !wagePeriods.contains(where: { $0.isOvertime != nil })
    else { return wagePeriods }

    var remaining = overtimeMinutes
    var result: [WagePeriod] = []
    for period in wagePeriods.reversed() {
      let overtime = min(max(0, period.durationMinutes), remaining)
      if overtime > 0 {
        result.append(
          // The total is all that says what overtime paid here, so it shows as one overtime part.
          WagePeriod(
            fromMin: period.toMin - overtime, toMin: period.toMin,
            baseRate: period.baseRate, supplementRate: period.supplementRate, isOvertime: true
          ))
        remaining -= overtime
      }
      if period.durationMinutes > overtime {
        result.append(
          WagePeriod(
            fromMin: period.fromMin, toMin: period.toMin - overtime,
            baseRate: period.baseRate, supplementRate: period.supplementRate, isOvertime: false,
            supplements: period.supplements
          ))
      }
    }
    return result.reversed()
  }

  /// Rates actually earned on paid intervals, with unpaid intervals restored at their original rates.
  /// This makes the displayed break deduction exclude supplements replaced by overtime.
  var preBreakWagePeriods: [WagePeriod] {
    guard overtimeApplied else { return originalWagePeriods }
    let paidPeriods = classifiedWagePeriods
    return originalWagePeriods.flatMap { original -> [WagePeriod] in
      let overlapping = paidPeriods.filter {
        $0.toMin > original.fromMin && $0.fromMin < original.toMin
      }
      var points = Set([original.fromMin, original.toMin])
      for period in overlapping {
        points.insert(max(original.fromMin, period.fromMin))
        points.insert(min(original.toMin, period.toMin))
      }
      let sorted = points.sorted()
      return zip(sorted, sorted.dropFirst()).map { from, to in
        let earned = overlapping.first { $0.fromMin <= from && $0.toMin >= to } ?? original
        return WagePeriod(
          fromMin: from, toMin: to,
          baseRate: earned.baseRate, supplementRate: earned.supplementRate,
          isOvertime: earned.isOvertime, supplements: earned.supplements
        )
      }
    }
  }

  /// Net pay after tax (if tax settings provided)
  func netPay(taxEnabled: Bool, taxPercentage: Double) -> Double {
    guard taxEnabled else { return gross }
    return gross * (1 - taxPercentage / 100)
  }

  /// Tax amount (if tax settings provided)
  func taxAmount(taxEnabled: Bool, taxPercentage: Double) -> Double {
    guard taxEnabled else { return 0 }
    return gross * taxPercentage / 100
  }
}

// MARK: - Shift With Computations

/// The saved periods and final tax rate used by the engine for this shift.
/// Keeping this on the result prevents views from reapplying account-wide tax defaults.
struct ShiftCalculationContext: Equatable {
  let wageSnapshotId: String?
  let taxSnapshotId: String?
  let scheduledPayoutDate: String
  let effectiveTaxPercentage: Double
  let halfTaxApplied: Bool
}

/// Shift combined with computed payroll data and tax settings
struct ShiftWithComputations: Identifiable, Equatable {
  let shift: ShiftRow
  let computed: ShiftComputed
  /// Whether tax is enabled for this shift's payout
  let taxEnabled: Bool
  /// Tax percentage for this shift's payout
  let taxPercentage: Double
  var calculationContext: ShiftCalculationContext?

  var effectiveTaxPercentage: Double {
    calculationContext?.effectiveTaxPercentage ?? taxPercentage
  }

  var id: String { shift.id }
  var shiftDate: String { shift.shift_date }
  var startTime: String { shift.start_time }
  var endTime: String { shift.end_time }
  var isVirtual: Bool { shift.isVirtual }
  var createdAt: Date? {
    shift.created_at.flatMap { FormatterCache.iso8601Formatter().date(from: $0) }
  }
  var updatedAt: Date? { shift.updated_at }
  var note: String? { shift.note }

  /// Net pay after tax
  var netPay: Double {
    computed.netPay(taxEnabled: taxEnabled, taxPercentage: effectiveTaxPercentage)
  }

  /// Tax amount
  var taxAmount: Double {
    computed.taxAmount(taxEnabled: taxEnabled, taxPercentage: effectiveTaxPercentage)
  }

  /// Gross pay
  var grossPay: Double {
    computed.gross
  }

  /// Paid hours
  var paidHours: Double {
    computed.paidHours
  }

  /// The wage snapshot the payroll engine picked for this shift.
  /// `snapshots` holds every job's snapshots, so a lookup by date alone can return another job's snapshot.
  func wageSnapshot(in snapshots: [WageSnapshot]) -> WageSnapshot? {
    guard let snapshotId = calculationContext?.wageSnapshotId else { return nil }
    return snapshots.first { $0.id == snapshotId }
  }
}

enum ShiftNoteSupport {
  static func normalize(_ note: String?) -> String? {
    guard let note else { return nil }
    let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? nil : trimmed
  }

  static func normalizeDateSpecificNotes(_ notes: [String: String]?) -> [String: String]? {
    guard let notes else { return nil }
    let normalized = notes.reduce(into: [String: String]()) { result, entry in
      guard let note = normalize(entry.value) else { return }
      result[entry.key] = note
    }
    return normalized.isEmpty ? nil : normalized
  }
}

// MARK: - Shift Totals

/// Monthly totals summary with half-tax and conflict exclusion support
/// Port of lib/shifts/monthlyTotals.ts ShiftTotals
struct ShiftTotals: Equatable {
  /// Total gross pay for all shifts (projected)
  let gross: Double
  /// Total net pay after tax (with half-tax applied if applicable)
  let net: Double
  /// Total supplement pay
  let supplement: Double
  /// Gross pay for completed shifts only (earned to date)
  let completedGross: Double
  /// Net pay for completed shifts only
  let completedNet: Double

  /// Zero totals for empty state
  internal static var zero: Self {
    Self(gross: 0, net: 0, supplement: 0, completedGross: 0, completedNet: 0)
  }
}
