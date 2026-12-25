import XCTest

@testable import Tidex

final class OnboardingCurrencyResolverTests: XCTestCase {
  private let carryoverKey = "preAuthPreferredCurrency"

  override func tearDown() {
    UserDefaults.standard.removeObject(forKey: carryoverKey)
    super.tearDown()
  }

  func testDetectDefaultCurrencyUsesISOCurrencyCodeBeforeRegionFallback() {
    XCTAssertEqual(
      OnboardingCurrencyResolver.detectDefaultCurrency(locale: Locale(identifier: "en_CA")),
      "C$"
    )
    XCTAssertEqual(
      OnboardingCurrencyResolver.detectDefaultCurrency(locale: Locale(identifier: "en_AU")),
      "A$"
    )
    XCTAssertEqual(
      OnboardingCurrencyResolver.detectDefaultCurrency(locale: Locale(identifier: "en_SG")),
      "S$"
    )
  }

  func testHourlyRateInputParserPreservesTwoDecimalValues() {
    XCTAssertEqual(HourlyRateInputFormatter.parse("184.54"), 184.54)
    XCTAssertEqual(HourlyRateInputFormatter.parse("184,54"), 184.54)
    XCTAssertEqual(HourlyRateInputFormatter.roundedToCents(184.545), 184.55)
  }

  func testATaxRateOrHourCountTypedWithACommaKeepsItsDecimals() {
    // The decimal pad types a comma in Norway, also with the app in English.
    // A supplement amount is shown with grouping and read back when the field closes.
    XCTAssertEqual(HourlyRateInputFormatter.parse("5,000"), 5_000)
    XCTAssertEqual(HourlyRateInputFormatter.parse("5.000"), 5_000)
    XCTAssertEqual(HourlyRateInputFormatter.parse("12,5"), 12.5)

    XCTAssertEqual(TypedNumber.parse("37,5"), 37.5)
    XCTAssertEqual(TypedNumber.parse("33,33"), 33.33)
    XCTAssertEqual(TypedNumber.parse("37.5"), 37.5)
    XCTAssertEqual(TypedNumber.parse("22,"), 22)
    XCTAssertEqual(TypedNumber.parse("33,55", maxFractionDigits: 1), 33.6)
    XCTAssertNil(TypedNumber.parse(""))
    XCTAssertNil(TypedNumber.parse(","))
  }

  func testHourlyRateInputParserHandlesGroupedDecimalValues() {
    XCTAssertEqual(HourlyRateInputFormatter.parse("1,234"), 1_234)
    XCTAssertEqual(HourlyRateInputFormatter.parse("1.234"), 1_234)
    XCTAssertEqual(HourlyRateInputFormatter.parse("1 234,56"), 1_234.56)
    XCTAssertEqual(HourlyRateInputFormatter.parse("1,234.56"), 1_234.56)
    XCTAssertEqual(HourlyRateInputFormatter.parse("1.234,56"), 1_234.56)
  }

  func testDetectDefaultCurrencyFallsBackToNorwegianLanguageThenDollar() {
    XCTAssertEqual(
      OnboardingCurrencyResolver.detectDefaultCurrency(locale: Locale(identifier: "nb_CH")),
      "kr"
    )
    XCTAssertEqual(
      OnboardingCurrencyResolver.detectDefaultCurrency(locale: Locale(identifier: "en_CH")),
      "$"
    )
  }

  func testOnlyNonKroneCurrenciesUseSimpleSetup() {
    let data = OnboardingData()

    data.currency = "kr"
    XCTAssertFalse(data.usesSimpleSetup)

    for currency in ["$", "€", "£", "zł", "₩"] {
      data.currency = currency
      XCTAssertTrue(data.usesSimpleSetup, currency)
    }
  }

  func testSimpleSetupDefaultsTurnOffBreakAndTaxDeductions() {
    let data = OnboardingData()
    data.currency = "€"
    data.breakEnabled = true
    data.taxEnabled = true

    data.applySimpleSetupDefaults()

    XCTAssertFalse(data.breakEnabled)
    XCTAssertFalse(data.taxEnabled)
    XCTAssertEqual(data.wageType, .custom)
    XCTAssertTrue(data.resolvedSupplements.rules.isEmpty)
  }
}
