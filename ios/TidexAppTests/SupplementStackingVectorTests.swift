import XCTest

@testable import Tidex

/// backend/scripts/supplement-stacking-vectors.ts writes supplement rules with the local rules the
/// shared TypeScript function says add to an agreement rule. This test runs the app's port on the
/// same rules and expects the same indexes.
final class SupplementStackingVectorTests: XCTestCase {
  private struct Vectors: Decodable {
    let cases: [Case]
  }

  private struct Case: Decodable {
    let name: String
    let rules: [SupplementRule]
    let conflicts: [Conflict]
  }

  private struct Conflict: Decodable, Equatable {
    let localIndex: Int
    let agreementIndexes: [Int]
  }

  func testLocalRulesAddToAgreementRulesAsTheSharedFunctionSays() throws {
    let url = try XCTUnwrap(
      Bundle(for: Self.self).url(forResource: "SupplementStackingVectors", withExtension: "json"),
      "SupplementStackingVectors.json is missing from the test bundle")
    let vectors = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
    XCTAssertFalse(vectors.cases.isEmpty)
    for vector in vectors.cases {
      let actual = vector.rules.stackingConflicts().map {
        Conflict(localIndex: $0.localIndex, agreementIndexes: $0.agreementIndexes)
      }
      XCTAssertEqual(actual, vector.conflicts, vector.name)
    }
  }
}
