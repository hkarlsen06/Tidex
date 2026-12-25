import XCTest

/// Whole user journeys through the real app, with the offline screenshot fixture as data.
@MainActor
final class ShiftJourneyUITests: XCTestCase {
  private let timeout: TimeInterval = 30

  override internal func setUpWithError() throws {
    continueAfterFailure = false
  }

  /// Adds a shift on an empty day, checks that the schedule shows it with its pay, changes
  /// its start and deletes it.
  /// This runs the Add screen, the local store, the payroll engine and the schedule together.
  @MainActor
  func testAShiftIsAddedEditedAndDeletedOnTheSchedule() {
    let app = XCUIApplication()
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-defaultStartupTab", "shifts",
    ]
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "app-store-screenshots"
    app.launchEnvironment["TIDEX_SCREENSHOT_JOB"] = "NAV"
    app.launch()

    let date = Self.emptyFixtureDay()
    let emptyDay = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label == %@", date)).firstMatch
    XCTAssertTrue(emptyDay.waitForExistence(timeout: timeout), app.debugDescription)
    emptyDay.tap()

    saveNineToFiveShift(in: app)

    let savedDay = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH %@", date + ",")).firstMatch
    XCTAssertTrue(savedDay.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertTrue(savedDay.label.contains("09:00 to 17:00"), savedDay.label)
    XCTAssertTrue(savedDay.label.contains("after tax"), savedDay.label)

    savedDay.tap()
    changeStart(to: "1000", in: app)
    let editedDay = app.descendants(matching: .any).matching(
      NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", date, "10:00 to 17:00")
    ).firstMatch
    XCTAssertTrue(editedDay.waitForExistence(timeout: timeout), app.debugDescription)

    editedDay.tap()
    let delete = app.buttons["Delete Shift"]
    XCTAssertTrue(delete.waitForExistence(timeout: timeout), app.debugDescription)
    delete.tap()
    let confirm = app.alerts["Delete Shift?"].buttons["Delete Shift"]
    XCTAssertTrue(confirm.waitForExistence(timeout: timeout), app.debugDescription)
    confirm.tap()

    XCTAssertTrue(emptyDay.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertFalse(savedDay.exists, "The deleted shift must leave the schedule")
  }

  /// Changes the start of the shift Home features, from its details, and sees the new time there.
  func testTheFeaturedShiftIsEditedFromHome() {
    let app = XCUIApplication()
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-defaultStartupTab", "home",
    ]
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "app-store-screenshots"
    // While the shift is in progress, Home shows the current time in place of its end.
    app.launchEnvironment["TZ"] = TidexAppUITests.timeZone(whereItIs: 6)
    app.launch()

    func featuredShift(from start: String) -> XCUIElement {
      app.buttons.matching(
        NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", start, "17:00")
      ).firstMatch
    }
    let shift = featuredShift(from: "09:00")
    XCTAssertTrue(shift.waitForExistence(timeout: timeout), app.debugDescription)
    shift.tap()
    changeStart(to: "1000", in: app)
    XCTAssertTrue(
      featuredShift(from: "10:00").waitForExistence(timeout: timeout), app.debugDescription)
  }

  /// A user with a job and no shifts adds a first shift from the Home prompt, and saving it
  /// closes Add on Schedule.
  func testFirstShiftFromHomePromptShowsOnTheSchedule() {
    let app = XCUIApplication()
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-defaultStartupTab", "home",
    ]
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "app-store-screenshots"
    app.launchEnvironment["TIDEX_TEST_NO_SHIFTS"] = "1"
    app.launch()

    let addFirstShift = app.buttons["first-shift.add-shift"]
    XCTAssertTrue(addFirstShift.waitForExistence(timeout: timeout), app.debugDescription)
    addFirstShift.tap()

    let start = app.textFields["Start"]
    XCTAssertTrue(start.waitForExistence(timeout: timeout), "Add Shift did not open")
    start.tap()
    start.typeText("0900")
    app.textFields["End"].typeText("1700")
    let preview = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", "after tax")).firstMatch
    XCTAssertTrue(preview.waitForExistence(timeout: timeout), app.debugDescription)
    // A complete end time closes the keyboard, which brings back the bottom controls.
    let save = app.buttons["add-shift.save"]
    XCTAssertTrue(save.waitForExistence(timeout: timeout), app.debugDescription)
    save.tap()
    dismissNotificationPrompt(timeout: 10)

    let scheduleTab = app.tabBars.buttons["Schedule"]
    let scheduleSelected = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "isSelected == true"), object: scheduleTab)
    XCTAssertEqual(
      XCTWaiter.wait(for: [scheduleSelected], timeout: timeout), .completed, app.debugDescription)
    let savedDay = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH %@", Self.scheduleLabel(for: .now) + ","))
      .firstMatch
    XCTAssertTrue(savedDay.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertTrue(savedDay.label.contains("09:00 to 17:00"), savedDay.label)
  }

  func testPaymentSuggestionCancelPreservesShiftAndSaveLeavesDayWithoutHours() {
    let app = XCUIApplication()
    launchPaymentJourney(app)
    let date = Self.emptyFixtureDay()
    let emptyDay = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label == %@", date)).firstMatch
    XCTAssertTrue(emptyDay.waitForExistence(timeout: timeout), app.debugDescription)
    let store = app.staticTexts["ui-testing.payment-store"]
    XCTAssertTrue(store.waitForExistence(timeout: timeout))
    let initialStore = store.label
    emptyDay.tap()
    selectNineToFive(in: app)
    let offer = app.buttons["add-shift.payment-adjustment"]
    XCTAssertTrue(offer.waitForExistence(timeout: timeout), app.debugDescription)
    retainScreenshot(app, name: "payment-suggestion")
    offer.tap()
    let amount = app.textFields["payroll-adjustment.amount"]
    XCTAssertTrue(amount.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertEqual(amount.value as? String, "2000.0")
    retainScreenshot(app, name: "payment-editor")
    app.swipeUp()
    retainScreenshot(app, name: "payment-editor-date")
    app.swipeDown()
    app.buttons["Cancel"].tap()
    XCTAssertTrue(offer.waitForExistence(timeout: timeout), "Cancel must retain the unsaved shift")
    offer.tap()
    XCTAssertTrue(amount.waitForExistence(timeout: timeout))
    app.buttons["Save"].tap()
    let expectedStore = initialStore.replacingOccurrences(
      of: "adjustments=0;amounts=",
      with: "adjustments=1;amounts=2000.0")
    let persisted = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "label == %@", expectedStore), object: store)
    XCTAssertEqual(XCTWaiter.wait(for: [persisted], timeout: timeout), .completed, store.label)
    // The closing Add screen still names the unsaved shift's pay on this day.
    XCTAssertTrue(offer.waitForNonExistence(timeout: timeout), app.debugDescription)
    XCTAssertTrue(emptyDay.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertFalse(
      app.descendants(matching: .any)
        .matching(NSPredicate(format: "label BEGINSWITH %@", date + ",")).firstMatch.exists,
      "A payment must not create a shift or add worked hours")
  }

  func testSwitchingAgreementsClearsTheOldChoicesAndSavesTheExactVariant() {
    let app = XCUIApplication()
    launchTariffJourney(app, type: "riksavtalen_hotel", language: "en", theme: "dark")
    let picker = app.buttons["tariff.category-picker"]
    XCTAssertTrue(picker.waitForExistence(timeout: timeout), app.debugDescription)
    picker.tap()
    app.buttons["tariff.category.2"].tap()
    XCTAssertTrue(app.buttons["Continue"].isEnabled)
    let agreement = app.buttons["tariff.agreement"]
    agreement.tap()
    let search = app.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: timeout), app.debugDescription)
    search.tap()
    search.typeText("HK")
    let retail = app.buttons["tariff.family.hk_retail"]
    XCTAssertTrue(retail.waitForExistence(timeout: timeout), app.debugDescription)
    retail.tap()
    XCTAssertTrue(picker.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertFalse(
      app.buttons["Continue"].isEnabled, "The hotel category must not carry over to retail")

    agreement.tap()
    XCTAssertTrue(search.waitForExistence(timeout: timeout), app.debugDescription)
    search.tap()
    search.typeText("hotel")
    retainScreenshot(app, name: "tariff-agreement-search")
    let family = app.buttons["tariff.family.riksavtalen"]
    XCTAssertTrue(family.waitForExistence(timeout: timeout), app.debugDescription)
    family.tap()
    XCTAssertFalse(app.buttons["Continue"].isEnabled)
    chooseTariffOption(app, dimension: "week", value: "35.5")
    XCTAssertFalse(app.buttons["Continue"].isEnabled)
    app.buttons["Hourly wage"].tap()
    app.buttons["Tariff"].tap()
    XCTAssertEqual(app.buttons["tariff.dimension.week"].value as? String, "35.5 hours")
    chooseTariffOption(app, dimension: "night_role", value: "manual")
    XCTAssertTrue(picker.waitForExistence(timeout: timeout), app.debugDescription)
    picker.tap()
    let category = app.buttons["tariff.category.7"]
    XCTAssertTrue(category.waitForExistence(timeout: timeout))
    for _ in 0..<6 where !category.isHittable { app.swipeUp() }
    category.tap()
    retainScreenshot(app, name: "tariff-night-guard-setup")
    app.buttons["Continue"].tap()
    let saved = app.staticTexts["tariff.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: timeout), app.debugDescription)
    XCTAssertEqual(saved.label, "riksavtalen_manual_355|7|230.98")
  }

  private func chooseTariffOption(_ app: XCUIApplication, dimension: String, value: String) {
    let picker = app.buttons["tariff.dimension.\(dimension)"]
    XCTAssertTrue(picker.waitForExistence(timeout: timeout), app.debugDescription)
    for _ in 0..<5 where !picker.isHittable { app.swipeUp() }
    picker.tap()
    let option = app.buttons["tariff.option.\(dimension).\(value)"]
    XCTAssertTrue(option.waitForExistence(timeout: timeout), app.debugDescription)
    option.tap()
  }

  private func launchTariffJourney(
    _ app: XCUIApplication, type: String, language: String, theme: String, largeText: Bool = false,
    region: String = "NO"
  ) {
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(\(language))", "-AppleLocale", "\(language)_\(region)",
      "-cachedTheme", theme,
    ]
    if largeText {
      app.launchArguments += [
        "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
      ]
    }
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "design-review"
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "tariff-catalogue"
    app.launchEnvironment["TIDEX_TEST_TARIFFS"] = "1"
    app.launchEnvironment["TIDEX_TEST_TARIFF_TYPE"] = type
    app.launch()
  }

  private func launchPaymentJourney(_ app: XCUIApplication) {
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-defaultStartupTab", "shifts",
    ]
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "app-store-screenshots"
    app.launchEnvironment["TIDEX_SCREENSHOT_JOB"] = "NAV"
    app.launchEnvironment["TIDEX_TEST_PAYMENTS"] = "1"
    if ProcessInfo.processInfo.environment["TIDEX_QA_LARGE"] == "1" {
      app.launchArguments += [
        "-cachedTheme", "dark", "-UIPreferredContentSizeCategoryName",
        "UICTContentSizeCategoryAccessibilityXXXL",
      ]
    }
    app.launch()
    if ProcessInfo.processInfo.environment["TIDEX_QA_LARGE"] == "1" {
      app.buttons["Show calendar"].tap()
    }
  }

  /// Edits the start in the open shift details, saves and closes them.
  private func changeStart(to digits: String, in app: XCUIApplication) {
    let edit = app.buttons["shift-details.edit"]
    XCTAssertTrue(edit.waitForExistence(timeout: timeout), app.debugDescription)
    edit.tap()
    let start = app.textFields["Start"]
    XCTAssertTrue(start.waitForExistence(timeout: timeout), app.debugDescription)
    // The time is right-aligned, so a tap at the trailing edge puts the cursor after it.
    start.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    start.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4) + digits)
    app.buttons["Save"].tap()
    let done = app.buttons["Done"]
    if done.waitForExistence(timeout: 5) { done.tap() }
  }

  private func retainScreenshot(_ app: XCUIApplication, name: String) {
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  /// Saves a 09:00 to 17:00 single shift on the date the Add screen opened with.
  private func saveNineToFiveShift(in app: XCUIApplication) {
    selectNineToFive(in: app)
    app.buttons["add-shift.save"].tap()
    dismissNotificationPrompt()
  }

  private func selectNineToFive(in app: XCUIApplication) {
    let singleMode = app.buttons["add-shift.mode.single"]
    XCTAssertTrue(singleMode.waitForExistence(timeout: timeout), app.debugDescription)
    if !singleMode.isSelected {
      singleMode.tap()
    }
    let recentTime = app.recentNineToFive
    XCTAssertTrue(recentTime.waitForExistence(timeout: timeout), app.debugDescription)
    let preview = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", "after tax")).firstMatch
    // A restored draft may already have this range selected; tapping it again clears it.
    if !preview.waitForExistence(timeout: 2) {
      recentTime.tap()
    }
    XCTAssertTrue(preview.waitForExistence(timeout: timeout), app.debugDescription)
  }

  /// The day the fixture leaves empty, as the schedule's accessibility label names it.
  /// `AppStoreScreenshotFixture.shiftDays` never puts a shift on the 21st or 23rd unless it is
  /// today, so pick the one that isn't today.
  private static func emptyFixtureDay() -> String {
    let calendar = Calendar(identifier: .gregorian)
    var components = calendar.dateComponents([.year, .month, .day], from: .now)
    components.day = components.day == 23 ? 21 : 23
    return scheduleLabel(for: calendar.date(from: components) ?? .now)
  }

  private static func scheduleLabel(for date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US")
    formatter.dateFormat = "EEEE, MMMM d"
    return formatter.string(from: date)
  }

  /// Saving a shift can ask for notification permission for shift reminders. After a first
  /// shift the prompt waits for the confetti to fall.
  private func dismissNotificationPrompt(timeout: TimeInterval = 3) {
    let alert = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.firstMatch
    if alert.waitForExistence(timeout: timeout) {
      alert.buttons.element(boundBy: 0).tap()
    }
  }
}
