import XCTest

@testable import Tidex

internal final class AppGateTests: XCTestCase {
  internal func testOlderVersionIsBlockedForUpdate() {
    let config: AppGateConfig = AppGateConfig(minimumVersion: "3.1.0", maintenance: false)

    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.0.9", prefersNorwegian: false),
      .updateRequired)
  }

  internal func testSameOrNewerVersionIsNotBlocked() {
    let config: AppGateConfig = AppGateConfig(minimumVersion: "3.1.0", maintenance: false)

    XCTAssertNil(AppGateConfig.block(for: config, appVersion: "3.1.0", prefersNorwegian: false))
    XCTAssertNil(AppGateConfig.block(for: config, appVersion: "3.10.0", prefersNorwegian: false))
  }

  internal func testMaintenanceBlocksCurrentVersion() {
    let config: AppGateConfig = AppGateConfig(minimumVersion: "3.0.0", maintenance: true)

    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.0.0", prefersNorwegian: false),
      .maintenance(message: nil))
  }

  internal func testMaintenanceShowsTheOperatorsTextInTheReadersLanguage() throws {
    let json =
      #"{"maintenance": true, "maintenanceMessage": {"en": " Back by 07:00 ", "nb": "Tilbake 07.00"}}"#
    let config = try JSONDecoder().decode(AppGateConfig.self, from: Data(json.utf8))

    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.1.0", prefersNorwegian: false),
      .maintenance(message: "Back by 07:00"))
    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.1.0", prefersNorwegian: true),
      .maintenance(message: "Tilbake 07.00"))
  }

  internal func testMaintenanceTextFallsBackToTheOtherLanguageThenTheStandardText() throws {
    let englishOnly = AppGateConfig(
      maintenance: true, maintenanceMessage: MaintenanceMessage(en: "Back soon", nb: " "))

    XCTAssertEqual(
      AppGateConfig.block(for: englishOnly, appVersion: "3.1.0", prefersNorwegian: true),
      .maintenance(message: "Back soon"))
    XCTAssertEqual(
      AppGateConfig.block(
        for: AppGateConfig(maintenance: true, maintenanceMessage: MaintenanceMessage()),
        appVersion: "3.1.0",
        prefersNorwegian: false),
      .maintenance(message: nil))
  }

  internal func testMessageWithoutMaintenanceDoesNotBlock() throws {
    let json =
      #"{"maintenance": false, "maintenanceMessage": {"en": "Back soon", "nb": "Straks tilbake"}}"#
    let config = try JSONDecoder().decode(AppGateConfig.self, from: Data(json.utf8))

    XCTAssertNil(AppGateConfig.block(for: config, appVersion: "3.1.0", prefersNorwegian: false))
  }

  internal func testMalformedMessageStillShowsMaintenance() throws {
    let notAnObject = #"{"maintenance": true, "maintenanceMessage": "Back soon"}"#
    let englishNotText =
      #"{"maintenance": true, "maintenanceMessage": {"en": 5, "nb": "Straks tilbake"}}"#
    let first = try JSONDecoder().decode(AppGateConfig.self, from: Data(notAnObject.utf8))
    let second = try JSONDecoder().decode(AppGateConfig.self, from: Data(englishNotText.utf8))

    XCTAssertEqual(
      AppGateConfig.block(for: first, appVersion: "3.1.0", prefersNorwegian: false),
      .maintenance(message: nil))
    XCTAssertEqual(
      AppGateConfig.block(for: second, appVersion: "3.1.0", prefersNorwegian: false),
      .maintenance(message: "Straks tilbake"))
  }

  internal func testUpdateWinsOverMaintenance() {
    let config: AppGateConfig = AppGateConfig(minimumVersion: "4.0.0", maintenance: true)

    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.0.0", prefersNorwegian: false),
      .updateRequired)
  }

  internal func testMissingFieldsDoNotBlock() throws {
    let config: AppGateConfig = try JSONDecoder().decode(AppGateConfig.self, from: Data("{}".utf8))

    XCTAssertNil(AppGateConfig.block(for: config, appVersion: "1.0", prefersNorwegian: false))
  }

  internal func testVersionComparisonTreatsMissingPartsAsZero() {
    XCTAssertFalse(AppGateConfig.isVersion("3.0", olderThan: "3.0.0"))
    XCTAssertTrue(AppGateConfig.isVersion("3.0", olderThan: "3.0.1"))
    XCTAssertFalse(AppGateConfig.isVersion("3.0.1", olderThan: "3"))
    XCTAssertTrue(AppGateConfig.isVersion("2.9.9", olderThan: "3"))
  }

  internal func testValidListingsAreParsed() throws {
    let json = """
      {"aiListings": {"claude": "https://claude.ai/directory/tidex", "chatgpt": "https://chatgpt.com/apps/tidex"}}
      """
    let config = try JSONDecoder().decode(AppGateConfig.self, from: Data(json.utf8))

    XCTAssertEqual(config.aiListings[.claude]?.absoluteString, "https://claude.ai/directory/tidex")
    XCTAssertEqual(config.aiListings[.chatGPT]?.absoluteString, "https://chatgpt.com/apps/tidex")
  }

  internal func testUnsafeListingsAreDroppedAndGateStillWorks() throws {
    let json = """
      {"minimumVersion": "3.1.0", "aiListings": {"claude": "https://evil.example/claude.ai", "chatgpt": "http://chatgpt.com/apps/tidex", "other": "not a url"}}
      """
    let config = try JSONDecoder().decode(AppGateConfig.self, from: Data(json.utf8))

    XCTAssertTrue(config.aiListings.isEmpty)
    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.0.0", prefersNorwegian: false),
      .updateRequired)
  }

  internal func testGarbageListingValuesDoNotBreakTheGate() throws {
    let json = #"{"minimumVersion": "3.1.0", "aiListings": {"claude": 5, "chatgpt": ["x"]}}"#
    let config = try JSONDecoder().decode(AppGateConfig.self, from: Data(json.utf8))

    XCTAssertTrue(config.aiListings.isEmpty)
    XCTAssertEqual(
      AppGateConfig.block(for: config, appVersion: "3.0.0", prefersNorwegian: false),
      .updateRequired)
  }

  internal func testConfigWithoutListingsStillDecodes() throws {
    let json = #"{"minimumVersion": "3.1.0", "maintenance": false}"#
    let config = try JSONDecoder().decode(AppGateConfig.self, from: Data(json.utf8))

    XCTAssertTrue(config.aiListings.isEmpty)
    XCTAssertNil(AppGateConfig.block(for: config, appVersion: "3.1.0", prefersNorwegian: false))
  }
}
