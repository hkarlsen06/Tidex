import Foundation

/// A wage on a collective agreement: the table rate of the level plus the user's own addition, such
/// as a trade certificate supplement or local pay. The addition is negative for a wage below the
/// table. The entry saves the whole wage as `hourly_wage` and the addition as `wage_addition`, so a
/// new level or agreement period moves the wage by the table's change.
enum AgreementWage {
  /// Amounts are kept in whole øre, as the server stores them.
  static func rounded(_ amount: Double) -> Double {
    (amount * 100).rounded() / 100
  }

  static func wage(tableRate: Double, addition: Double) -> Double {
    rounded(tableRate + addition)
  }

  /// The addition a typed wage means, or 0 at the table rate.
  static func addition(wage: Double, tableRate: Double) -> Double {
    rounded(wage - tableRate)
  }
}
