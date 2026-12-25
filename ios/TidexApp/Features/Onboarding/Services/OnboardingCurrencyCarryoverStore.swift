import Foundation

/// Stores the preferred pre-auth onboarding currency for post-auth bootstrap.
internal enum OnboardingCurrencyCarryoverStore {
  private static let key: String = "preAuthPreferredCurrency"

  /// The currency picked before sign-in, else the one the device's region suggests.
  internal static var preferredOrDetected: String {
    readValidPreferredCurrency() ?? OnboardingCurrencyResolver.detectDefaultCurrency()
  }

  private static func readValidPreferredCurrency() -> String? {
    guard let symbol = UserDefaults.standard.string(forKey: key) else {
      return nil
    }

    guard OnboardingCurrencyResolver.isSupportedCurrency(symbol) else {
      UserDefaults.standard.removeObject(forKey: key)
      return nil
    }

    return symbol
  }

  internal static func writePreferredCurrency(_ symbol: String) {
    guard OnboardingCurrencyResolver.isSupportedCurrency(symbol) else {
      return
    }
    UserDefaults.standard.set(symbol, forKey: key)
  }

  internal static func clearPreferredCurrency() {
    UserDefaults.standard.removeObject(forKey: key)
  }
}
