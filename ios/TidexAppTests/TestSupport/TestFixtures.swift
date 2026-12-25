import Foundation
import SwiftData
import XCTest

@testable import Tidex

enum TestFixtures {
  /// An empty in-memory store with every model the app saves.
  static func inMemoryContainer() throws -> ModelContainer {
    let schema = Schema(versionedSchema: SchemaV5.self)
    let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
    return try ModelContainer(for: schema, configurations: [configuration])
  }

  /// A direct thread without messages.
  static func friendThread(id: String, counterpartUserId: String = "friend-1") -> FriendThread {
    FriendThread(
      id: id,
      kind: .direct,
      title: nil,
      avatarUrl: nil,
      metadataData: nil,
      counterpartUserId: counterpartUserId,
      counterpartDisplayName: "Friend",
      counterpartProfilePictureUrl: nil,
      counterpartOAuthAvatarUrl: nil,
      lastMessageId: nil,
      lastMessageSenderId: nil,
      lastMessageAt: nil,
      lastMessageBody: nil,
      lastMessageHasImage: false,
      unreadCount: 0,
      muted: false,
      createdAt: Date(timeIntervalSince1970: 1_700_000_000)
    )
  }

  static func wageSnapshot(
    id: String = UUID().uuidString,
    fromDate: String? = nil,
    hourlyWage: Double = 200,
    supplements: [SupplementRule] = [],
    taxEnabled: Bool? = nil,
    taxPercentage: Double? = nil,
    breakEnabled: Bool? = nil,
    breakMethod: String? = nil,
    breakThresholdHours: Double? = nil,
    breakDeductionMinutes: Int? = nil,
    breakOffsetMinutes: Int? = nil,
    jobId: String? = nil,
    overtime: OvertimeConfig = .disabled
  ) -> WageSnapshot {
    WageSnapshot(
      id: id,
      user_id: "user-1",
      job_id: jobId,
      from_date: fromDate,
      hourly_wage: hourlyWage,
      wage_level: nil,
      tariff_type_id: nil,
      supplements: SupplementRulesSnapshot(rules: supplements),
      overtime: overtime,
      tax_enabled: taxEnabled,
      tax_percentage: taxPercentage,
      break_enabled: breakEnabled,
      break_method: breakMethod,
      break_threshold_hours: breakThresholdHours,
      break_deduction_minutes: breakDeductionMinutes,
      break_offset_minutes: breakOffsetMinutes,
      created_at: nil
    )
  }

  /// A snapshot on pay grade 3 of a collective agreement.
  static func agreementWageSnapshot(
    id: String = UUID().uuidString,
    fromDate: String? = nil,
    supplements: [SupplementRule],
    overtime: OvertimeConfig = .disabled,
    hourlyWage: Double = 220,
    wageAddition: Double? = nil
  ) -> WageSnapshot {
    WageSnapshot(
      id: id,
      user_id: "user-1",
      from_date: fromDate,
      hourly_wage: hourlyWage,
      wage_level: 3,
      tariff_type_id: "hotel",
      supplements: SupplementRulesSnapshot(rules: supplements),
      overtime: overtime,
      tax_enabled: nil,
      tax_percentage: nil,
      break_enabled: nil,
      break_method: nil,
      break_threshold_hours: nil,
      break_deduction_minutes: nil,
      wage_addition: wageAddition,
      created_at: nil
    )
  }

  static func shift(
    id: String = UUID().uuidString,
    shiftDate: String,
    startTime: String,
    endTime: String,
    jobId: String? = nil,
    note: String? = nil,
    customPauseWindows: CustomPauseWindows? = nil,
    customSupplements: CustomSupplementsData? = nil
  ) -> ShiftRow {
    ShiftRow(
      id: id,
      user_id: "user-1",
      job_id: jobId,
      shift_date: shiftDate,
      start_time: startTime,
      end_time: endTime,
      note: note,
      custom_pause_windows: customPauseWindows,
      custom_supplements: customSupplements,
      created_at: nil,
      updated_at: nil,
      recurring_id: nil,
      recurring_anchor_weekday: nil
    )
  }

  static func job(
    id: String,
    isDefault: Bool,
    currency: String = "kr",
    payrollDay: Int? = 25,
    halfTaxMonth: Int? = nil,
    payPeriod: PayPeriod? = nil,
    payPeriodHistory: [PayPeriodChange] = [],
    paydayHistory: [PaydayChange] = []
  ) -> Job {
    Job(
      id: id,
      user_id: "user-1",
      name: "Job \(id)",
      color: nil,
      currency: currency,
      is_default: isDefault,
      sort_order: 0,
      payroll_day: payrollDay,
      half_tax_month: halfTaxMonth,
      monthly_goal: nil,
      archived_at: nil,
      deleted_at: nil,
      created_at: nil,
      updated_at: nil,
      pay_period: payPeriod,
      pay_period_history: payPeriodHistory,
      payday_history: paydayHistory
    )
  }

  static func computedShift(
    id: String,
    shiftDate: String,
    startTime: String,
    endTime: String,
    jobId: String? = nil,
    gross: Double,
    supplementPay: Double = 0,
    taxEnabled: Bool = false,
    taxPercentage: Double = 0
  ) -> ShiftWithComputations {
    let shift = self.shift(
      id: id,
      shiftDate: shiftDate,
      startTime: startTime,
      endTime: endTime,
      jobId: jobId,
      note: nil,
      customPauseWindows: nil,
      customSupplements: nil
    )

    let basePay = max(0, gross - supplementPay)
    let computed = ShiftComputed(
      id: id,
      durationHours: 8,
      paidHours: 8,
      basePay: basePay,
      supplementPay: supplementPay,
      gross: gross,
      wagePeriods: [],
      originalWagePeriods: [],
      breakAudit: BreakAudit(method: .none, thresholdHours: 0, deductedHours: 0, notes: [])
    )

    return ShiftWithComputations(
      shift: shift,
      computed: computed,
      taxEnabled: taxEnabled,
      taxPercentage: taxPercentage
    )
  }
}

// Models can't leave the actor's context, so tests read unmanaged copies.
extension LocalStoreActor {
  func allJobCopies(userId: String) throws -> sending [LocalJob] {
    copies(of: try getAllJobs(userId: userId))
  }

  func allUserShiftCopies(userId: String) throws -> sending [LocalUserShift] {
    copies(of: try getAllUserShifts(userId: userId))
  }

  func allRecurringShiftCopies(userId: String) throws -> sending [LocalRecurringShift] {
    copies(of: try getAllRecurringShifts(userId: userId))
  }

  func allWageSnapshotCopies(userId: String) throws -> sending [LocalWageSnapshot] {
    copies(of: try getAllWageSnapshots(userId: userId))
  }

  func allPayrollAdjustmentCopies(userId: String) throws -> sending [LocalPayrollAdjustment] {
    copies(of: try getAllPayrollAdjustments(userId: userId))
  }

  func conflictedPayrollAdjustmentIds(userId: String) throws -> [String] {
    try getConflicts(userId: userId).payrollAdjustments.map(\.id)
  }
}

extension XCTestCase {
  /// A store path in its own folder, deleted when the test ends.
  func temporaryStoreURL() throws -> URL {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try FileManager.default.removeItem(at: directory) }
    return directory.appendingPathComponent("default.store")
  }
}
