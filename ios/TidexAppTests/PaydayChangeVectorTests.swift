import XCTest

@testable import Tidex

/// The assistant's save_job records a payday change with a TypeScript port of these rules.
/// backend/scripts/payday-history.test.ts checks the port against the same vectors.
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
      let payroll_day: Int  // swiftlint:disable:this identifier_name
      let payday_history: [PaydayChange]  // swiftlint:disable:this identifier_name
      let today: String
      let expected_window_start: String  // swiftlint:disable:this identifier_name
    }

    let changes: [Change]
    let first_unpaid: [FirstUnpaid]  // swiftlint:disable:this identifier_name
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
        periods: .always(vector.period), today: vector.today)
      XCTAssertEqual(draft.windowStart, vector.expected_window_start, vector.name)
    }
  }
}
