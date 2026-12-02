import XCTest

@testable import Tidex

/// The assistant's save_job records payday and pay period changes with a TypeScript port of these
/// rules. backend/scripts/payday-history.test.ts and pay-period-history.test.ts check the port
/// against the same vectors.
final class PaydayChangeVectorTests: XCTestCase {
  private struct Vectors: Decodable {
    struct Change: Decodable {
      let name: String
      let period: PayPeriod
      let payroll_day: Int  // swiftlint:disable:this identifier_name
      let payday_history: [PaydayChange]  // swiftlint:disable:this identifier_name
      let new_payroll_day: Int  // swiftlint:disable:this identifier_name
      let first_window_date: String  // swiftlint:disable:this identifier_name
      let expected_payroll_day: Int  // swiftlint:disable:this identifier_name
      let expected_payday_history: [PaydayChange]  // swiftlint:disable:this identifier_name
    }

    struct FirstUnpaid: Decodable {
      let name: String
      let period: PayPeriod
      let pay_period_history: [PayPeriodChange]?  // swiftlint:disable:this identifier_name
      let payroll_day: Int  // swiftlint:disable:this identifier_name
      let payday_history: [PaydayChange]  // swiftlint:disable:this identifier_name
      let today: String
      let expected_window_start: String  // swiftlint:disable:this identifier_name
    }

    struct PayPeriodChangeVector: Decodable {
      let name: String
      let period: PayPeriod
      let pay_period_history: [PayPeriodChange]  // swiftlint:disable:this identifier_name
      let new_period: PayPeriod  // swiftlint:disable:this identifier_name
      let after_window_ending: String?  // swiftlint:disable:this identifier_name
      let expected_period: PayPeriod  // swiftlint:disable:this identifier_name
      let expected_pay_period_history: [PayPeriodChange]  // swiftlint:disable:this identifier_name
    }

    struct DateWindow: Decodable {
      let date: String
      let window: String
    }

    struct PaidIn: Decodable {
      let month: String
      let windows: [String]
    }

    struct PayWindows: Decodable {
      let name: String
      let period: PayPeriod
      let pay_period_history: [PayPeriodChange]  // swiftlint:disable:this identifier_name
      let payroll_day: Int  // swiftlint:disable:this identifier_name
      let payday_history: [PaydayChange]  // swiftlint:disable:this identifier_name
      let dates: [DateWindow]
      let paid_in: [PaidIn]  // swiftlint:disable:this identifier_name
    }

    let changes: [Change]
    let first_unpaid: [FirstUnpaid]  // swiftlint:disable:this identifier_name
    let pay_period_changes: [PayPeriodChangeVector]  // swiftlint:disable:this identifier_name
    let pay_windows: [PayWindows]  // swiftlint:disable:this identifier_name
  }

  private func vectors() throws -> Vectors {
    let url = try XCTUnwrap(
      Bundle(for: Self.self).url(forResource: "PaydayChangeVectors", withExtension: "json"),
      "PaydayChangeVectors.json is missing from the test bundle")
    return try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
  }

  func testChangingThePaydayMatchesTheVectors() throws {
    let changes = try vectors().changes
    XCTAssertFalse(changes.isEmpty)
    for vector in changes {
      let changed = PaydayTimeline(payrollDay: vector.payroll_day, history: vector.payday_history)
        .changingPayday(
          to: vector.new_payroll_day, fromFirstWindowOnOrAfter: vector.first_window_date,
          periods: .always(vector.period))
      XCTAssertEqual(
        changed,
        PaydayTimeline(
          payrollDay: vector.expected_payroll_day, history: vector.expected_payday_history),
        vector.name)
    }
  }

  func testTheFirstUnpaidPeriodMatchesTheVectors() throws {
    let cases = try vectors().first_unpaid
    XCTAssertFalse(cases.isEmpty)
    for vector in cases {
      let draft = PaydayChangeDraft(
        current: PaydayTimeline(payrollDay: vector.payroll_day, history: vector.payday_history),
        periods: PayPeriodTimeline(
          current: vector.period, history: vector.pay_period_history ?? []),
        today: vector.today)
      XCTAssertEqual(draft.windowStart, vector.expected_window_start, vector.name)
    }
  }

  func testChangingThePayPeriodMatchesTheVectors() throws {
    let changes = try vectors().pay_period_changes
    XCTAssertFalse(changes.isEmpty)
    for vector in changes {
      XCTAssertEqual(
        PayPeriodTimeline(current: vector.period, history: vector.pay_period_history)
          .changingPayPeriod(to: vector.new_period, afterWindowEnding: vector.after_window_ending),
        PayPeriodTimeline(
          current: vector.expected_period, history: vector.expected_pay_period_history),
        vector.name)
    }
  }

  func testPayWindowsAcrossPayPeriodChangesMatchTheVectors() throws {
    let cases = try vectors().pay_windows
    XCTAssertFalse(cases.isEmpty)
    func described(_ window: PayWindow?) -> String? {
      window.map { "\($0.start)..\($0.end) -> \($0.payoutDate)" }
    }
    for vector in cases {
      let schedule = PayoutSchedule(
        periods: PayPeriodTimeline(current: vector.period, history: vector.pay_period_history),
        payrollDay: vector.payroll_day, paydayHistory: vector.payday_history)
      for date in vector.dates {
        XCTAssertEqual(
          described(schedule.window(containing: date.date)), date.window,
          "\(vector.name): \(date.date)")
      }
      for paid in vector.paid_in {
        let parts = paid.month.split(separator: "-").compactMap { Int($0) }
        XCTAssertEqual(
          schedule.windows(paidInYear: parts[0], month: parts[1]).compactMap(described),
          paid.windows, "\(vector.name): \(paid.month)")
      }
    }
  }
}
