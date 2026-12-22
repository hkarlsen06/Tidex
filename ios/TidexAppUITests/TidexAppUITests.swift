import XCTest

@MainActor
final class TidexAppUITests: XCTestCase {
  private enum AccessibilityID {
    static let composerTextField = "friends-thread-composer.text-field"
    static let sendButton = "friends-thread-composer.send-button"
    static let replyCancelButton = "friends-thread-composer.reply-cancel"
    static let attachmentToggleButton = "friends-thread-composer.attachment-toggle"
    static let uiTestingError = "ui-testing.error"
    static let popoverDismissRegion = "PopoverDismissRegion"
    static let loginRevealEmail = "login.reveal-email"
    static let loginEmailOrPhone = "login.email-or-phone"
    static let loginCreateAccount = "login.create-account"
    static let loginForgotPassword = "login.forgot-password"
  }

  private let defaultTimeout: TimeInterval = 15
  private let composerPlaceholder = "Message"
  private let sendButtonLabel = "Send message"
  private let seededIncomingMessage = "Initial incoming message"
  private let sentMessageText = "UI test send"
  private let commonDeleteLabel = "Delete"
  private let commonCancelLabel = "Cancel"
  private let deleteConfirmationTitle = "Delete this conversation?"

  override internal func setUpWithError() throws {
    continueAfterFailure = false
  }

  @MainActor
  func testTaxSettingExplainsTheFlatPercentage() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-history-tariff-editor"
    app.launch()
    let taxToggle = app.switches["pay-settings.tax-toggle"]
    XCTAssertTrue(taxToggle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    flip(taxToggle)
    let hint = text(containingLabel: "one flat percentage", in: app)
    _ = hint.waitForExistence(timeout: 3)
    attachAppStoreScreenshot(app, name: "billing-tax-flat-rate")
    XCTAssertTrue(hint.exists, app.debugDescription)
  }

  @MainActor
  func testCurrentPayTaxRowShowsTheSetupAndChangesTaxFromIt() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let taxSettings = app.buttons["pay-settings.review-tax"]
    XCTAssertTrue(taxSettings.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(taxSettings.label.contains("15%"), taxSettings.label)
    let payday = app.buttons["pay-settings.current.payday"]
    XCTAssertTrue(payday.label.contains("Next payout December 15"), payday.label)
    attachAppStoreScreenshot(app, name: "pay-current-card")
    if !taxSettings.isHittable { app.swipeUp() }
    taxSettings.tap()
    let change = app.buttons["pay-setup.change"]
    XCTAssertTrue(change.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(
      app.buttons["pay-change.continue"].exists, "A row shows the setup, not a checklist")
    XCTAssertTrue(
      text(containingLabel: "December 15", in: app).exists, "The tax names the payout it applies to"
    )
    attachAppStoreScreenshot(app, name: "pay-setup-tax")
    change.tap()
    let taxToggle = app.switches["pay-settings.tax-toggle"]
    XCTAssertTrue(taxToggle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(taxToggle.isHittable, "Tax settings should open as their own editor")
    attachAppStoreScreenshot(app, name: "pay-tax-change")
    app.buttons["25%"].tap()
    // The 1 December entry keeps 30% tax and starts before the 15 December payout.
    XCTAssertTrue(app.staticTexts["pay-editor.tax-later-change"].exists, app.debugDescription)
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // Sunday 15 November was paid on the 13th, so the change starts the day after that payday.
    XCTAssertEqual(saved.label, "create|200.0|2026-11-16|25.0")
  }

  @MainActor
  func testAddingAChangeCopiesTheSelectedDatesSettingsAndCarriesForward() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let add = app.buttons["pay-history.add-change"]
    XCTAssertTrue(add.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    if !add.isHittable { app.swipeUp() }
    add.tap()
    let breaks = app.buttons["pay-change.breaks"]
    XCTAssertTrue(breaks.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(app.buttons["pay-change.continue"].isEnabled, app.debugDescription)
    breaks.tap()
    app.buttons["pay-change.continue"].tap()
    let methods = app.buttons["pay-settings.break-method"]
    XCTAssertTrue(methods.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    methods.tap()
    let threshold = app.steppers["pay-settings.break-threshold"]
    for _ in 0..<3 where !threshold.isHittable { app.swipeUp() }
    threshold.buttons["pay-settings.break-threshold-Increment"].tap()
    attachAppStoreScreenshot(app, name: "pay-add-change-breaks")
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(
      saved.label, "create|200.0|2026-11-15|20.0;update:future|250.0|2026-12-01|30.0")
  }

  @MainActor
  func testCurrentPayWageRowShowsTheWageAndChangesOnlyTheWage() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let wage = app.buttons["pay-settings.current.wage"]
    XCTAssertTrue(wage.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    wage.tap()
    let change = app.buttons["pay-setup.change"]
    XCTAssertTrue(change.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(app.navigationBars["Hourly wage"].exists, app.debugDescription)
    XCTAssertTrue(text(containingLabel: "200", in: app).exists, app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-setup-wage")
    change.tap()
    XCTAssertTrue(
      app.navigationBars["Hourly wage"].waitForExistence(timeout: defaultTimeout),
      app.debugDescription)
    let slider = app.sliders.firstMatch
    XCTAssertTrue(slider.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(app.switches["pay-settings.tax-toggle"].exists, "Only the wage is edited")
    for _ in 0..<3 where !slider.isHittable { app.swipeUp() }
    slider.adjust(toNormalizedSliderPosition: 1)
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(saved.label, "create|550.0|2026-11-15|20.0")
  }

  @MainActor
  func testCheckingWageAndPaydaySavesBoth() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let add = app.buttons["pay-history.add-change"]
    XCTAssertTrue(add.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    if !add.isHittable { app.swipeUp() }
    add.tap()
    let wage = app.buttons["pay-change.wage"]
    XCTAssertTrue(wage.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    wage.tap()
    app.buttons["pay-change.payday"].tap()
    XCTAssertTrue(app.buttons["pay-change.pay-period"].exists, app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-what-changed-wage-and-payday")
    app.buttons["pay-change.continue"].tap()

    XCTAssertTrue(
      app.navigationBars["New change"].waitForExistence(timeout: defaultTimeout),
      app.debugDescription)
    let slider = app.sliders.firstMatch
    for _ in 0..<3 where !slider.isHittable { app.swipeUp() }
    slider.adjust(toNormalizedSliderPosition: 1)
    let day = app.buttons["22nd of each month"]
    for _ in 0..<8 where !day.isHittable { app.swipeUp() }
    day.tap()
    let period = app.buttons["payday-editor.window.2026-11-01"]
    for _ in 0..<3 where !period.isHittable { app.swipeUp() }
    XCTAssertTrue(period.isSelected, "The first pay period not yet paid is chosen")
    XCTAssertTrue(period.label.contains("December 22"), period.label)
    attachAppStoreScreenshot(app, name: "pay-new-change-wage-and-payday")
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // The wage entry from today, then October as the last period paid on the 15th.
    XCTAssertEqual(saved.label, "create|550.0|2026-11-15|20.0;payday|22|2026-10-31")
  }

  @MainActor
  func testOneChangeSavesANewHourlyWageAndTaxTogether() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let add = app.buttons["pay-history.add-change"]
    XCTAssertTrue(add.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    if !add.isHittable { app.swipeUp() }
    add.tap()
    let wage = app.buttons["pay-change.wage"]
    XCTAssertTrue(wage.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    wage.tap()
    app.buttons["pay-change.tax"].tap()
    XCTAssertTrue(wage.isSelected && app.buttons["pay-change.tax"].isSelected)
    attachAppStoreScreenshot(app, name: "pay-what-changed-wage-and-tax")
    app.buttons["pay-change.continue"].tap()

    XCTAssertTrue(
      app.navigationBars["New change"].waitForExistence(timeout: defaultTimeout),
      app.debugDescription)
    let help = text(containingLabel: "get the new pay", in: app)
    XCTAssertTrue(help.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(help.label.contains("The new tax applies from the payout on"), help.label)
    attachAppStoreScreenshot(app, name: "pay-new-change-wage-and-tax")
    let slider = app.sliders.firstMatch
    for _ in 0..<3 where !slider.isHittable { app.swipeUp() }
    slider.adjust(toNormalizedSliderPosition: 1)
    let shownRate = app.staticTexts["pay-settings.hourly-wage"].firstMatch
    XCTAssertTrue(shownRate.label.contains("550"), shownRate.label)
    let preset = app.buttons["25%"]
    for _ in 0..<6 where !preset.isHittable { app.swipeUp() }
    preset.tap()
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // One entry from the first day a tax change can start, with the new wage and tax.
    XCTAssertEqual(saved.label, "create|550.0|2026-11-16|25.0")
  }

  @MainActor
  func testPayHistoryEntryOpensItsDetailAndCorrectsItInPlace() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let period = app.buttons["pay-history.period.future"]
    XCTAssertTrue(period.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !period.isHittable { app.swipeUp() }
    XCTAssertTrue(period.isHittable, app.debugDescription)
    XCTAssertTrue(period.label.contains("Scheduled"), period.label)
    XCTAssertTrue(period.label.contains("200") && period.label.contains("250"), period.label)
    attachAppStoreScreenshot(app, name: "pay-history-change-log")
    period.tap()
    let correct = app.buttons["pay-history.entry.correct"]
    XCTAssertTrue(correct.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-history-entry-detail")
    for _ in 0..<4 where !correct.isHittable { app.swipeUp() }
    correct.tap()
    let impact = app.staticTexts["pay-editor.correction-impact"]
    XCTAssertTrue(impact.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(impact.label.contains("4 shifts from December 1, 2026."), impact.label)
    attachAppStoreScreenshot(app, name: "pay-history-entry-edit")
    let rate = app.staticTexts["pay-settings.hourly-wage"].firstMatch
    XCTAssertTrue(rate.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(rate.label.contains("250"), rate.label)
    let preset = app.buttons["25%"]
    for _ in 0..<6 where !preset.isHittable { app.swipeUp() }
    preset.tap()
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(saved.label, "update:future|250.0|2026-12-01|25.0")
  }

  @MainActor
  func testPaydayChangeFromAChosenPeriodShowsInHistoryAndCanBeRemoved() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let payday = app.buttons["pay-settings.current.payday"]
    XCTAssertTrue(payday.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(payday.label.contains("December 15"), payday.label)
    for _ in 0..<3 where !payday.isHittable { app.swipeUp() }
    payday.tap()
    let change = app.buttons["pay-setup.change"]
    XCTAssertTrue(change.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-setup-payday")
    change.tap()
    changePayday(in: app, to: "22nd of each month", startingWithPeriodPaid: "December 22")

    XCTAssertTrue(payday.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(payday.label.contains("Next payout December 22"), payday.label)
    let entry = app.buttons["pay-history.period.payday-2026-10-31"]
    XCTAssertTrue(entry.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !entry.isHittable { app.swipeUp() }
    XCTAssertTrue(entry.label.contains("15th") && entry.label.contains("22nd"), entry.label)
    attachAppStoreScreenshot(app, name: "pay-history-payday-change")
    entry.tap()
    let edit = app.buttons["pay-history.payday.edit"]
    XCTAssertTrue(edit.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    edit.tap()
    let newDay = app.buttons["21st of each month"]
    XCTAssertTrue(newDay.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(app.buttons["payday-editor.show-earlier"].exists, app.debugDescription)
    newDay.tap()
    attachAppStoreScreenshot(app, name: "pay-edit-payday-change")
    app.buttons["Save"].tap()
    XCTAssertTrue(payday.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !payday.isHittable { app.swipeDown() }
    XCTAssertTrue(payday.label.contains("21st of each month"), payday.label)
    for _ in 0..<4 where !entry.isHittable { app.swipeUp() }
    entry.tap()
    removePaydayChange(in: app)

    XCTAssertTrue(entry.waitForNonExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !payday.isHittable { app.swipeDown() }
    XCTAssertTrue(payday.label.contains("Next payout December 15"), payday.label)
  }

  @MainActor
  private func removePaydayChange(in app: XCUIApplication) {
    let remove = app.buttons["pay-history.payday.remove"]
    XCTAssertTrue(remove.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    remove.tap()
    let confirm = app.buttons.matching(
      NSPredicate(
        format: "label == %@ AND identifier != %@", "Remove this change",
        "pay-history.payday.remove")
    ).firstMatch
    XCTAssertTrue(confirm.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    confirm.tap()
  }

  @MainActor
  func testPayPeriodChangeFromAChosenPeriodListsTheFirstNewPeriod() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let row = app.buttons["pay-settings.current.pay-period"]
    XCTAssertTrue(row.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !row.isHittable { app.swipeUp() }
    row.tap()
    openChange(in: app)
    let custom = app.buttons["pay-period.custom-monthly"]
    XCTAssertTrue(custom.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    custom.tap()
    let sixteenth = app.buttons["pay-settings.day.16"]
    for _ in 0..<6 where !sixteenth.isHittable { app.swipeUp() }
    sixteenth.tap()

    // Each choice is the first period under the new one: it starts where the old one would
    // have, stops on the 15th and is paid with the whole period it ends.
    let november = app.buttons["payday-editor.window.2026-11-01"]
    for _ in 0..<6 where !november.isHittable { app.swipeUp() }
    XCTAssertTrue(november.isSelected, "The first pay period not yet paid is chosen")
    XCTAssertTrue(
      november.label.contains("November 1") && november.label.contains("15")
        && november.label.contains("December 15"), november.label)
    XCTAssertFalse(november.label.contains("30"), november.label)
    let december = app.buttons["payday-editor.window.2026-12-01"]
    for _ in 0..<3 where !december.isHittable { app.swipeUp() }
    XCTAssertTrue(
      december.label.contains("December 1") && december.label.contains("January 15"),
      december.label)
    XCTAssertFalse(december.label.contains("31"), december.label)
    december.tap()
    attachAppStoreScreenshot(app, name: "pay-period-change-from-december")
    app.buttons["Save"].tap()

    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // November is the last calendar month, and the 16th takes over from December 1.
    XCTAssertEqual(saved.label, "period|monthly(startDay: 16, payoutMonthOffset: 0)|2026-11-30")
  }

  @MainActor
  private func changePayday(
    in app: XCUIApplication, to day: String, startingWithPeriodPaid payout: String
  ) {
    let newDay = app.buttons[day]
    XCTAssertTrue(newDay.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    newDay.tap()
    let period = app.buttons.matching(
      NSPredicate(format: "label CONTAINS %@", "Paid on \(payout)")
    ).firstMatch
    XCTAssertTrue(period.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<3 where !period.isHittable { app.swipeUp() }
    period.tap()
    attachAppStoreScreenshot(app, name: "pay-change-payday")
    app.buttons["Save"].tap()
  }

  @MainActor
  func testSwitchingAnAgreementJobToCustomPayShowsWhichCopiedRulesAddOnTop() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "agreement-to-custom"
    app.launch()
    let custom = app.buttons["Hourly wage"]
    XCTAssertTrue(custom.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    custom.tap()
    let onTop = app.staticTexts.matching(NSPredicate(format: "label == %@", "On top"))
    XCTAssertTrue(onTop.firstMatch.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(onTop.count, 1, app.debugDescription)
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(saved.label, "custom|top,highest,highest")
  }

  @MainActor
  func testEditingALocalSupplementOpensTheSavedRule() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "local-supplements"
    app.launch()
    let edit = app.buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", "Edit supplement for")
    ).firstMatch
    XCTAssertTrue(edit.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !edit.isHittable { app.swipeUp() }
    edit.tap()
    XCTAssertTrue(
      app.navigationBars["Edit supplement"].waitForExistence(timeout: defaultTimeout),
      app.debugDescription)
    XCTAssertFalse(app.navigationBars["Add supplement"].exists, app.debugDescription)
  }

  func testHolidaySupplementDetailsSeparateChristmasEveFromChristmasDay() {
    for screen in ["tariff-supplements", "admin-supplements"] {
      let app = makeApp(scenario: "design-review")
      app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = screen
      app.launch()
      for (title, included, excluded) in [
        ("Public holidays", "Dec 25", "Dec 24"), ("Holiday eves", "Dec 24", "Dec 25"),
      ] {
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", title)).firstMatch
        for _ in 0..<10 where !row.isHittable { app.swipeUp() }
        XCTAssertTrue(row.isHittable, app.debugDescription)
        row.tap()
        let dates = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", included))
          .firstMatch
        XCTAssertTrue(dates.waitForExistence(timeout: defaultTimeout), app.debugDescription)
        XCTAssertFalse(dates.label.contains(excluded), dates.label)
        app.navigationBars[title].buttons["Done"].tap()
        XCTAssertTrue(dates.waitForNonExistence(timeout: defaultTimeout))
      }
    }
  }

  @MainActor
  func testEditingTaxPreservesSavedTariffWageAndSupplements() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-history-tariff-editor"
    app.launch()
    let taxToggle = app.switches["pay-settings.tax-toggle"]
    XCTAssertTrue(taxToggle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(taxToggle.isHittable, app.debugDescription)
    flip(taxToggle)
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(saved.label, "184.12|1|true")
  }

  @MainActor
  func testAdditionalWorkplaceSetupIncludesBreakAndTaxChoices() {
    verifyWorkplaceDeductionsSetup(screen: "job-pay-setup")
  }

  @MainActor
  func testAddingAWorkplaceIncludesBreakAndTaxChoices() {
    verifyWorkplaceDeductionsSetup(screen: "add-job-setup")
  }

  /// The server keeps the currency a job is created with, so Add job asks for it first.
  @MainActor
  func testANewJobIsCreatedWithTheChosenCurrency() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "add-job"
    app.launch()
    let name = app.textFields["Job name"]
    XCTAssertTrue(name.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    name.tap()
    name.typeText("Corner Shop\n")
    let currency = app.buttons["Currency"]
    XCTAssertTrue(currency.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    if !currency.isHittable { app.swipeUp() }
    currency.tap()
    let euro = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "€")).firstMatch
    for _ in 0..<4 where !euro.isHittable { app.swipeUp() }
    euro.tap()
    attachAppStoreScreenshot(app, name: "add-job-currency")
    app.buttons["Continue"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(saved.label, "€")
  }

  @MainActor
  func testASavedJobsCurrencyCannotBeEdited() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "edit-job"
    app.launch()
    let currency = app.descendants(matching: .any)["edit-job.currency"].firstMatch
    XCTAssertTrue(currency.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(currency.isEnabled && currency.elementType == .button)
  }

  @MainActor
  private func verifyWorkplaceDeductionsSetup(screen: String) {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = screen
    app.launch()
    let proceed = app.buttons["Continue"]
    XCTAssertTrue(proceed.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    proceed.tap()
    XCTAssertTrue(
      app.staticTexts["What's your hourly wage?"].waitForExistence(timeout: defaultTimeout),
      app.debugDescription)
    proceed.tap()
    let skip = app.buttons["Skip"]
    XCTAssertTrue(skip.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    skip.tap()
    XCTAssertTrue(app.staticTexts["Break deduction"].waitForExistence(timeout: defaultTimeout))
    attachAppStoreScreenshot(app, name: "\(screen)-deductions")
    proceed.tap()
    let taxChoice = app.switches.matching(
      NSPredicate(format: "label CONTAINS %@", "Show pay after tax")
    )
    .firstMatch
    XCTAssertTrue(taxChoice.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    taxChoice.tap()
    if !proceed.isHittable { app.swipeUp() }
    proceed.tap()
    app.buttons["Save"].tap()
    let saved = app.staticTexts["pay-history.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(saved.label, "true|true")
  }

  @MainActor
  func testCurrentPayCardRemainsUsableWithLargeText() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-accessibility"
    app.launch()
    let taxSettings = app.buttons["pay-settings.review-tax"]
    XCTAssertTrue(taxSettings.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-current-large-text-top")
    for _ in 0..<6 where !taxSettings.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(taxSettings.isHittable, app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-current-large-text")
    taxSettings.tap()
    openChange(in: app, screenshot: "pay-setup-large-text")
    let toggle = app.switches["pay-settings.tax-toggle"]
    XCTAssertTrue(toggle.waitForExistence(timeout: defaultTimeout))
    for _ in 0..<3 where !toggle.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(toggle.isHittable, app.debugDescription)
    let preset = app.buttons["25%"]
    for _ in 0..<3 where !preset.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(preset.isHittable, app.debugDescription)
    XCTAssertGreaterThanOrEqual(preset.frame.height, 44)
    preset.tap()
    XCTAssertTrue(preset.isSelected, app.debugDescription)
    attachAppStoreScreenshot(app, name: "pay-current-large-text-tax-editor")
    app.buttons["Cancel"].tap()
    let breaks = app.buttons["pay-settings.current.breaks"]
    XCTAssertTrue(breaks.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<6 where !breaks.isHittable { scrollUp(in: app.windows.firstMatch) }
    breaks.tap()
    openChange(in: app)
    let methods = app.buttons["pay-settings.break-method"]
    XCTAssertTrue(methods.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<5 where !methods.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(methods.isHittable, app.debugDescription)
    methods.tap()
    let threshold = app.steppers["pay-settings.break-threshold"]
    XCTAssertTrue(threshold.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<3 where !threshold.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(threshold.isHittable, app.debugDescription)
    threshold.buttons["pay-settings.break-threshold-Increment"].tap()
    XCTAssertEqual(threshold.value as? String, "6 hours")
    attachAppStoreScreenshot(app, name: "pay-current-large-text-break-editor")
  }

  @MainActor
  private func openChange(in app: XCUIApplication, screenshot: String? = nil) {
    let proceed = app.buttons["pay-setup.change"]
    XCTAssertTrue(proceed.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    if let screenshot { attachAppStoreScreenshot(app, name: screenshot) }
    for _ in 0..<4 where !proceed.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(proceed.isHittable, app.debugDescription)
    proceed.tap()
  }

  @MainActor
  func testOvertimeSetUpWithOneRateSavesTheRateAndWeeklyHours() {
    let app = launchOvertimeEditor("overtime-simple")
    let toggle = app.switches["pay-settings.overtime-toggle"]
    XCTAssertTrue(toggle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    flip(toggle)
    let everyHour = app.buttons["pay-settings.overtime-rate.0"]
    XCTAssertTrue(everyHour.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(everyHour.label.contains("Every day"), everyHour.label)
    XCTAssertTrue(everyHour.label.contains("+50%"), everyHour.label)
    attachAppStoreScreenshot(app, name: "overtime-simple-on")

    everyHour.tap()
    let done = app.buttons["overtime-rate.done"]
    XCTAssertTrue(done.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    app.buttons["+40%"].tap()
    XCTAssertTrue(text(containingLabel: "308", in: app).exists, app.debugDescription)
    attachAppStoreScreenshot(app, name: "overtime-rate-sheet")
    done.tap()
    app.buttons["pay-settings.overtime-rate.1"].tap()
    XCTAssertTrue(done.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    app.buttons["+100%"].tap()
    done.tap()
    typeOvertimeHours("37.5", in: app)

    XCTAssertTrue(everyHour.label.contains("+40%"), everyHour.label)
    attachAppStoreScreenshot(app, name: "overtime-simple-edited")
    app.buttons["Save"].tap()
    let saved = app.staticTexts["overtime.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(
      saved.label, "true|37.5|false|1234567 00:00-24:00 40;1234567 00:00-24:00 100 H|0|true")
    // The Current pay card names the percentages, not just the weekly hours.
    let summary = app.descendants(matching: .any)["overtime.saved-summary"].label
    XCTAssertTrue(summary.contains("+40\u{2013}100% after 37.5"), summary)
  }

  @MainActor
  func testOvertimeRateChangeKeepsTheOtherRatesAndAddsANightRate() {
    let app = launchOvertimeEditor("overtime-rates")
    let day = app.buttons["pay-settings.overtime-rate.1"]
    XCTAssertTrue(day.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(day.label.contains("Mon\u{2013}Sat"), day.label)
    XCTAssertTrue(day.label.contains("08:00\u{2013}21:00"), day.label)
    XCTAssertTrue(day.label.contains("375"), day.label)
    attachAppStoreScreenshot(app, name: "overtime-rates")

    day.tap()
    let done = app.buttons["overtime-rate.done"]
    XCTAssertTrue(done.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    app.buttons["+40%"].tap()
    done.tap()
    let add = app.buttons["pay-settings.overtime-add-rate"]
    for _ in 0..<4 where !add.isHittable { app.swipeUp() }
    add.tap()
    XCTAssertTrue(done.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(text(containingLabel: "Ends the next day", in: app).exists, app.debugDescription)
    attachAppStoreScreenshot(app, name: "overtime-new-night-rate")
    done.tap()
    let night = app.buttons["pay-settings.overtime-rate.4"]
    XCTAssertTrue(night.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(night.label.contains("21:00\u{2013}06:00"), night.label)
    attachAppStoreScreenshot(app, name: "overtime-rates-edited")

    app.buttons["Save"].tap()
    let saved = app.staticTexts["overtime.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(
      saved.label,
      "true|37.5|false|123456 00:00-08:00 100;123456 08:00-21:00 40;123456 21:00-24:00 100;"
        + "7 00:00-24:00 100 H;1234567 00:00-24:00 100 H;1234567 21:00-24:00 100;"
        + "1234567 00:00-06:00 100|0|true")
  }

  @MainActor
  func testOvertimeAgreementKeepsItsSetDatesWhenTheWeeklyHoursChange() {
    let app = launchOvertimeEditor("overtime-agreement")
    let hours = app.textFields["pay-settings.overtime-threshold"]
    XCTAssertTrue(hours.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(hours.value as? String, "37.5")
    typeOvertimeHours("40", in: app)
    let dates = app.buttons["pay-settings.overtime-dates.0"]
    for _ in 0..<6 where !dates.isHittable { app.swipeUp() }
    dates.tap()
    attachAppStoreScreenshot(app, name: "overtime-agreement-dates")

    app.buttons["Save"].tap()
    let saved = app.staticTexts["overtime.saved-result"]
    XCTAssertTrue(saved.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(saved.label.hasPrefix("true|40|false|123456 00:00-06:00 100;"), saved.label)
    XCTAssertTrue(saved.label.hasSuffix("|3|true"), saved.label)
  }

  /// The overtime editor in Norwegian, at the default and the largest text size, and the
  /// warning that keeps it from saving when a day has no rate.
  @MainActor
  func testPayChangesInNorwegianAndLargeText() {
    for largeText in [false, true] {
      let suffix = largeText ? "-large" : ""
      let app = norwegianDesignReview("pay-settings-review", largeText: largeText)
      let payday = app.buttons["pay-settings.current.payday"]
      XCTAssertTrue(payday.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      attachAppStoreScreenshot(app, name: "pay-current-nb\(suffix)")
      for _ in 0..<6 where !payday.isHittable { scrollUp(in: app.windows.firstMatch) }
      payday.tap()
      openChange(in: app, screenshot: "pay-setup-payday-nb\(suffix)")
      let day = app.buttons["pay-settings.day.22"]
      XCTAssertTrue(day.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      day.tap()
      attachAppStoreScreenshot(app, name: "pay-payday-editor-nb\(suffix)")
      let earlier = app.buttons["payday-editor.show-earlier"]
      for _ in 0..<8 where !earlier.isHittable { scrollUp(in: app.windows.firstMatch) }
      attachAppStoreScreenshot(app, name: "pay-payday-editor-nb\(suffix)-lower")
      app.terminate()

      let payout = norwegianDesignReview("pay-payout-change", largeText: largeText)
      let custom = payout.buttons["pay-period.custom-monthly"]
      for _ in 0..<6 where !custom.isHittable { scrollUp(in: payout.windows.firstMatch) }
      custom.tap()
      attachAppStoreScreenshot(payout, name: "pay-period-editor-nb\(suffix)")
      let example = payout.staticTexts["pay-period.example"]
      for _ in 0..<6 where !example.isHittable { scrollUp(in: payout.windows.firstMatch) }
      XCTAssertTrue(example.isHittable, payout.debugDescription)
      attachAppStoreScreenshot(payout, name: "pay-period-editor-nb\(suffix)-lower")
      payout.terminate()

      let editJob = norwegianDesignReview("edit-job", largeText: largeText)
      XCTAssertTrue(
        editJob.navigationBars.firstMatch.waitForExistence(timeout: defaultTimeout),
        editJob.debugDescription)
      attachAppStoreScreenshot(editJob, name: "edit-job-nb\(suffix)")
      editJob.terminate()

      let checklist = norwegianDesignReview("pay-what-changed", largeText: largeText)
      let period = checklist.buttons["pay-change.pay-period"]
      XCTAssertTrue(period.waitForExistence(timeout: defaultTimeout), checklist.debugDescription)
      period.tap()
      attachAppStoreScreenshot(checklist, name: "pay-what-changed-nb\(suffix)")
      checklist.terminate()
    }
  }

  @MainActor
  private func norwegianDesignReview(_ screen: String, largeText: Bool) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(nb)", "-AppleLocale", "nb_NO", "-cachedTheme", "dark",
    ]
    if largeText {
      app.launchArguments += [
        "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
      ]
    }
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "design-review"
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = screen
    app.launch()
    return app
  }

  @MainActor
  func testOvertimeEditorInNorwegianAndLargeText() {
    for largeText in [false, true] {
      let app = XCUIApplication()
      app.launchArguments = [
        "-ui-testing", "-AppleLanguages", "(nb)", "-AppleLocale", "nb_NO", "-cachedTheme", "dark",
      ]
      if largeText {
        app.launchArguments += [
          "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ]
      }
      app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "design-review"
      app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "overtime-rates"
      app.launch()
      let suffix = largeText ? "-large" : ""
      let first = app.buttons["pay-settings.overtime-rate.0"]
      XCTAssertTrue(first.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      attachAppStoreScreenshot(app, name: "overtime-rates-nb\(suffix)")
      let sunday = app.buttons["pay-settings.overtime-rate.3"]
      for _ in 0..<6 where !sunday.isHittable { app.swipeUp() }
      attachAppStoreScreenshot(app, name: "overtime-rates-nb\(suffix)-lower")
      sunday.tap()
      let delete = app.buttons["overtime-rate.delete"]
      XCTAssertTrue(delete.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      attachAppStoreScreenshot(app, name: "overtime-rate-sheet-nb\(suffix)")
      for _ in 0..<6 where !delete.isHittable { app.swipeUp() }
      delete.tap()
      let problem = app.descendants(matching: .any)["pay-settings.overtime-problem"]
      XCTAssertTrue(problem.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      XCTAssertTrue(problem.label.contains("Ingen sats dekker søndag."), problem.label)
      XCTAssertFalse(app.buttons["Lagre"].isEnabled, app.debugDescription)
      attachAppStoreScreenshot(app, name: "overtime-gap-nb\(suffix)")
      app.terminate()
    }
  }

  @MainActor
  func testOvernightPayrollBreakdownSeparatesOvertimeAndUnpaidBreak() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "payroll-breakdown"
    app.launch()
    let overtime = app.buttons["Overtime"]
    XCTAssertTrue(overtime.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // No tax is deducted, so the gross pay is the net pay the card adds up to.
    XCTAssertTrue(app.staticTexts["Net Pay"].exists, app.debugDescription)
    XCTAssertTrue(
      app.descendants(matching: .any)["shift-details.total-pay"].exists, app.debugDescription)
    overtime.tap()
    let midnight = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "⁺¹"))
      .firstMatch
    XCTAssertTrue(midnight.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    let deduction = app.buttons.matching(
      NSPredicate(format: "label CONTAINS %@", "Break deduction")
    )
    .firstMatch
    if !deduction.isHittable { app.swipeUp() }
    XCTAssertTrue(deduction.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    deduction.tap()
    attachAppStoreScreenshot(app, name: "payroll-night-overtime-and-break")
  }

  /// One App Store locale: app language, number locale, and fixture account with local pay.
  private struct ScreenshotLocale {
    let id: String
    let language: String
    let locale: String
    let currency: String
    let hourlyWage: Double
    let supplement: Double
    let name: String

    /// Formats an amount the way the app does, from the app's localization identifier.
    func amount(_ value: Double) -> String {
      let formatter = NumberFormatter()
      formatter.numberStyle = .decimal
      formatter.maximumFractionDigits = 0
      formatter.locale = Locale(identifier: language)
      return formatter.string(from: NSNumber(value: value)) ?? String(Int(value))
    }
  }

  // Keys match ios/app-store/metadata/app-info. ar_SA and th_TH keep their Islamic and Buddhist default calendars.
  // Wage plus supplement is a multiple of 5, so the net amounts (112 hours at 20% tax) are whole.
  private static let screenshotLocales: [ScreenshotLocale] = [
    .init(
      id: "en-US", language: "en", locale: "en_US",
      currency: "$", hourlyWage: 22, supplement: 3, name: "Emily"),
    .init(
      id: "no", language: "nb", locale: "nb_NO",
      currency: "kr", hourlyWage: 225, supplement: 25, name: "Ingrid"),
    .init(
      id: "sv", language: "sv", locale: "sv_SE",
      currency: "kr", hourlyWage: 185, supplement: 20, name: "Elin"),
    .init(
      id: "da", language: "da", locale: "da_DK",
      currency: "kr", hourlyWage: 180, supplement: 20, name: "Freja"),
    .init(
      id: "fi", language: "fi", locale: "fi_FI",
      currency: "€", hourlyWage: 17, supplement: 3, name: "Aino"),
    .init(
      id: "de-DE", language: "de", locale: "de_DE",
      currency: "€", hourlyWage: 17, supplement: 3, name: "Lena"),
    .init(
      id: "fr-FR", language: "fr", locale: "fr_FR",
      currency: "€", hourlyWage: 16, supplement: 4, name: "Camille"),
    .init(
      id: "es-ES", language: "es", locale: "es_ES",
      currency: "€", hourlyWage: 13, supplement: 2, name: "Lucía"),
    .init(
      id: "ca", language: "ca", locale: "ca_ES",
      currency: "€", hourlyWage: 13, supplement: 2, name: "Laia"),
    .init(
      id: "it", language: "it", locale: "it_IT",
      currency: "€", hourlyWage: 12, supplement: 3, name: "Giulia"),
    .init(
      id: "nl-NL", language: "nl", locale: "nl_NL",
      currency: "€", hourlyWage: 17, supplement: 3, name: "Sanne"),
    .init(
      id: "el", language: "el", locale: "el_GR",
      currency: "€", hourlyWage: 8, supplement: 2, name: "Ελένη"),
    .init(
      id: "sk", language: "sk", locale: "sk_SK",
      currency: "€", hourlyWage: 8, supplement: 2, name: "Zuzana"),
    .init(
      id: "hr", language: "hr", locale: "hr_HR",
      currency: "€", hourlyWage: 9, supplement: 1, name: "Ana"),
    .init(
      id: "cs", language: "cs", locale: "cs_CZ",
      currency: "Kč", hourlyWage: 220, supplement: 30, name: "Tereza"),
    .init(
      id: "pl", language: "pl", locale: "pl_PL",
      currency: "zł", hourlyWage: 35, supplement: 5, name: "Zuzanna"),
    .init(
      id: "pt-BR", language: "pt-BR", locale: "pt_BR",
      currency: "R$", hourlyWage: 25, supplement: 5, name: "Beatriz"),
    .init(
      id: "ru", language: "ru", locale: "ru_RU",
      currency: "₽", hourlyWage: 400, supplement: 50, name: "Анна"),
    .init(
      id: "uk", language: "uk", locale: "uk_UA",
      currency: "₴", hourlyWage: 120, supplement: 15, name: "Олена"),
    .init(
      id: "ro", language: "ro", locale: "ro_RO",
      currency: "lei", hourlyWage: 30, supplement: 5, name: "Ioana"),
    .init(
      id: "hu", language: "hu", locale: "hu_HU",
      currency: "Ft", hourlyWage: 2_600, supplement: 300, name: "Réka"),
    .init(
      id: "tr", language: "tr", locale: "tr_TR",
      currency: "₺", hourlyWage: 160, supplement: 20, name: "Elif"),
    .init(
      id: "ar-SA", language: "ar", locale: "ar_SA",
      currency: "ر.س", hourlyWage: 35, supplement: 5, name: "نورة"),
    .init(
      id: "he", language: "he", locale: "he_IL",
      currency: "₪", hourlyWage: 45, supplement: 5, name: "נועה"),
    .init(
      id: "hi", language: "hi", locale: "hi_IN",
      currency: "₹", hourlyWage: 150, supplement: 25, name: "प्रिया"),
    .init(
      id: "th", language: "th", locale: "th_TH",
      currency: "฿", hourlyWage: 80, supplement: 10, name: "ปราง"),
    .init(
      id: "vi", language: "vi", locale: "vi_VN",
      currency: "₫", hourlyWage: 30_000, supplement: 5_000, name: "Linh"),
    .init(
      id: "id", language: "id", locale: "id_ID",
      currency: "Rp", hourlyWage: 25_000, supplement: 3_000, name: "Putri"),
    .init(
      id: "ja", language: "ja", locale: "ja_JP",
      currency: "¥", hourlyWage: 1_300, supplement: 200, name: "さくら"),
    .init(
      id: "ko", language: "ko", locale: "ko_KR",
      currency: "₩", hourlyWage: 12_000, supplement: 1_500, name: "지민"),
    .init(
      id: "zh-Hans", language: "zh-Hans", locale: "zh_CN",
      currency: "¥", hourlyWage: 30, supplement: 5, name: "思雨"),
    .init(
      id: "zh-Hant", language: "zh-Hant", locale: "zh_TW",
      currency: "NT$", hourlyWage: 200, supplement: 25, name: "怡君"),
  ]

  /// Captures the App Store screens for every locale, or the comma-separated
  /// TIDEX_SCREENSHOT_LOCALES (set TEST_RUNNER_TIDEX_SCREENSHOT_LOCALES on xcodebuild).
  /// With several simulators listed in TIDEX_SCREENSHOT_SHARDS, each takes every nth locale.
  @MainActor
  func testAppStoreScreenshots() {
    // All 32 locales run in this one test, about 50 seconds each, so the test wrapper's five-minute limit is too short.
    executionTimeAllowance = 3_600
    let environment = ProcessInfo.processInfo.environment
    let selected = environment["TIDEX_SCREENSHOT_LOCALES"]?.split(separator: ",").map(String.init)
    let shards =
      environment["TIDEX_SCREENSHOT_SHARDS"]?.split(separator: ",").map(String.init) ?? []
    let shard = shards.firstIndex(of: environment["SIMULATOR_UDID"] ?? "")
    XCTAssertTrue(
      shards.isEmpty || shard != nil, "This simulator is not in TIDEX_SCREENSHOT_SHARDS")
    let specs = Self.screenshotLocales.filter { selected?.contains($0.id) ?? true }
      .enumerated().filter { shard == nil || $0.offset % shards.count == shard }.map(\.element)
    let avatar = Bundle(for: Self.self).bundleURL.appending(path: "screenshot-avatar.png").path
    XCTAssertTrue(FileManager.default.fileExists(atPath: avatar), avatar)
    for spec in specs {
      let app = launchScreenshotApp(spec, avatar: avatar)
      // The fixture has 112 shift hours before adding one more 8-hour shift.
      let rate = spec.hourlyWage + spec.supplement
      let earnings = text(containingLabel: spec.amount(112 * rate * 0.8), in: app)
      XCTAssertTrue(earnings.waitForExistence(timeout: 30), "\(spec.id)\n\(app.debugDescription)")
      XCTAssertFalse(app.staticTexts["screenshot.error"].exists)
      if spec.id == "en-US" {
        assertHomeContentInsets(app)
      }
      attachAppStoreScreenshot(app, name: "\(spec.id)-01-home")

      capturePayrollScreenshot(app, id: spec.id)

      let statsTab = localizedTab(at: 2, symbol: "chart.bar.xaxis", in: app)
      XCTAssertTrue(statsTab.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      statsTab.tap()
      XCTAssertTrue(
        statsHero(in: app).waitForExistence(timeout: defaultTimeout), app.debugDescription)
      XCTAssertTrue(earnings.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      attachAppStoreScreenshot(app, name: "\(spec.id)-02-statistics")

      let scheduleTab = localizedTab(at: 1, symbol: "calendar", in: app)
      XCTAssertTrue(scheduleTab.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      scheduleTab.tap()
      let calendarTime = app.staticTexts.matching(NSPredicate(format: "label == %@", "09:00"))
        .firstMatch
      XCTAssertTrue(calendarTime.waitForExistence(timeout: 30), app.debugDescription)
      attachAppStoreScreenshot(app, name: "\(spec.id)-03-schedule")
      captureAddScreenshot(app, id: spec.id, total: spec.amount(96 * rate))
    }
  }

  @MainActor
  private func assertHomeContentInsets(_ app: XCUIApplication) {
    let clockIn = app.buttons["Clock in"]
    let clockOut = app.buttons["Clock out"]
    let payout = app.staticTexts["Next payout"]
    XCTAssertTrue(clockIn.waitForExistence(timeout: defaultTimeout))
    XCTAssertTrue(clockOut.exists)
    XCTAssertTrue(payout.waitForExistence(timeout: defaultTimeout))
    let window = app.windows.firstMatch.frame
    XCTAssertGreaterThanOrEqual(
      clockIn.frame.minX - window.minX, 39,
      "Home content must leave a 40-point margin at each screen edge")
    XCTAssertGreaterThanOrEqual(
      window.maxX - clockOut.frame.maxX, 39, app.debugDescription)
    XCTAssertEqual(payout.frame.minX, clockIn.frame.minX, accuracy: 1)
  }

  @MainActor
  private func launchScreenshotApp(_ spec: ScreenshotLocale, avatar: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-ui-testing", "-AppleLanguages", "(\(spec.language))", "-AppleLocale", spec.locale,
      "-defaultStartupTab", "home", "-AppleInterfaceStyle", "Dark", "-cachedTheme", "dark",
    ]
    app.launchEnvironment = [
      "TIDEX_UI_TEST_SCENARIO": "app-store-screenshots",
      "TIDEX_SCREENSHOT_NAME": spec.name,
      "TIDEX_SCREENSHOT_AVATAR": avatar,
      "TIDEX_SCREENSHOT_CURRENCY": spec.currency,
      "TIDEX_SCREENSHOT_HOURLY_WAGE": String(spec.hourlyWage),
      "TIDEX_SCREENSHOT_SUPPLEMENT": String(spec.supplement),
      "TZ": Self.screenshotTimeZone(),
    ]
    app.launch()
    return app
  }

  /// A whole-hour UTC offset where it is now 11 o'clock, so the fixture's 09:00 to 17:00 shift
  /// today is in progress whenever the capture runs. Etc/GMT names flip the sign.
  private static func screenshotTimeZone() -> String {
    var utc = Calendar(identifier: .gregorian)
    utc.timeZone = .gmt
    var offset = 11 - utc.component(.hour, from: .now)
    if offset < -12 { offset += 24 }
    if offset > 14 { offset -= 24 }
    return offset == 0 ? "Etc/GMT" : "Etc/GMT\(offset > 0 ? "-" : "+")\(abs(offset))"
  }

  @MainActor
  private func capturePayrollScreenshot(_ app: XCUIApplication, id: String) {
    // The card's title; other parts of the card, such as the date, open popovers instead.
    let payroll = app.staticTexts.matching(identifier: "home.payroll-card").firstMatch
    XCTAssertTrue(payroll.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    payroll.tap()
    let done = app.buttons["payroll-details.done"]
    XCTAssertTrue(done.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    let supplements = app.buttons["payroll-details.supplements"]
    XCTAssertTrue(supplements.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    supplements.tap()
    // The expanded breakdown includes the pay-settings link and needs the large detent. Drag the
    // sheet header at the screen's centre, since Done sits on either side depending on direction.
    // With several simulators running, the sheet can still be moving or miss a drag, so wait for
    // the link to fit and drag again from the header's current position if it does not.
    let paySettings = app.buttons["payroll-details.pay-settings"]
    let window = app.windows.firstMatch
    let fits = { paySettings.exists && window.frame.contains(paySettings.frame) }
    for _ in 0..<3 where !fits() {
      let header = window.coordinate(withNormalizedOffset: .zero)
        .withOffset(CGVector(dx: window.frame.width / 2, dy: done.frame.midY - window.frame.minY))
      header.press(
        forDuration: 0.1,
        thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)))
      let deadline = Date.now.addingTimeInterval(3)
      while !fits(), Date.now < deadline {
        Thread.sleep(forTimeInterval: 0.25)
      }
    }
    XCTAssertTrue(fits(), "Pay-settings link must fit in the screenshot\n\(app.debugDescription)")
    attachAppStoreScreenshot(app, name: "\(id)-04-payroll")
    done.tap()
    // A tap while the sheet is still closing is lost.
    XCTAssertTrue(done.waitForNonExistence(timeout: defaultTimeout), app.debugDescription)
  }

  @MainActor
  private func captureAddScreenshot(_ app: XCUIApplication, id: String, total: String) {
    openAddShift(in: app)
    let recentTime = app.buttons.matching(
      NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*")
    )
    .firstMatch
    XCTAssertTrue(recentTime.waitForExistence(timeout: 30), app.debugDescription)
    let previewTotal = text(containingLabel: total, in: app)
    // A restored draft may already have this range selected; tapping it again clears it.
    if !previewTotal.waitForExistence(timeout: 2) {
      recentTime.tap()
    }
    XCTAssertTrue(previewTotal.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    attachAppStoreScreenshot(app, name: "\(id)-05-add")
    app.terminate()
  }

  @MainActor
  private func attachAppStoreScreenshot(_ app: XCUIApplication, name: String) {
    // Currency transitions can still be animating after their accessibility value updates.
    Thread.sleep(forTimeInterval: 1)
    XCTAssertFalse(
      app.descendants(matching: .any)["sync.status"].exists || app.buttons["sync.retry"].exists,
      "A sync status pill must not appear in \(name)\n\(app.debugDescription)")
    let attachment = XCTAttachment(screenshot: app.windows.firstMatch.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  /// Walks the screens that show money amounts and checks that each amount says what it is.
  @MainActor
  func testMoneyAmountsSayWhatTheyAre() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += [
      "-defaultStartupTab", "home", "-AppleInterfaceStyle", "Dark", "-cachedTheme", "dark",
    ]
    app.launch()
    let earnings = app.staticTexts.matching(
      NSPredicate(format: "label MATCHES %@", ".*22[^0-9]?400.*")
    )
    .firstMatch
    XCTAssertTrue(earnings.waitForExistence(timeout: 30), app.debugDescription)
    let monthName = Date.now.formatted(
      .dateTime.month(.wide).locale(Locale(identifier: "en_US")))
    XCTAssertTrue(text(containingLabel: "After tax in \(monthName)", in: app).exists)
    XCTAssertTrue(text(containingLabel: "+17% vs previous month", in: app).exists)
    attachAppStoreScreenshot(app, name: "money-01-home")

    navigationTab(named: "Stats", in: app).tap()
    XCTAssertTrue(
      statsHero(in: app).waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(earnings.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // Stats names the previous month where Home says "previous month".
    let previousMonth = Calendar(identifier: .gregorian).date(byAdding: .month, value: -1, to: .now)
    let previousMonthName = (previousMonth ?? .now).formatted(
      .dateTime.month(.wide).locale(Locale(identifier: "en_US")))
    XCTAssertTrue(
      text(containingLabel: "+17% vs \(previousMonthName)", in: app).exists, app.debugDescription)
    attachAppStoreScreenshot(app, name: "money-02-stats")

    app.buttons["Schedule"].firstMatch.tap()
    let shiftTime = app.staticTexts.matching(NSPredicate(format: "label == %@", "09:00")).firstMatch
    XCTAssertTrue(shiftTime.waitForExistence(timeout: 30), app.debugDescription)
    XCTAssertTrue(text(containingLabel: "before tax", in: app).exists)
    attachAppStoreScreenshot(app, name: "money-03-schedule")

    openAddShift(in: app)
    let recentTime = app.buttons.matching(
      NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*")
    )
    .firstMatch
    XCTAssertTrue(recentTime.waitForExistence(timeout: 30), app.debugDescription)
    let previewTotal = app.staticTexts.matching(
      NSPredicate(format: "label MATCHES %@", ".*24[^0-9]?000.*")
    ).firstMatch
    if !previewTotal.waitForExistence(timeout: 2) {
      recentTime.tap()
    }
    XCTAssertTrue(previewTotal.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(text(containingLabel: "after tax", in: app).exists)
    attachAppStoreScreenshot(app, name: "money-04-add")
    app.terminate()
    captureMoneyFixtureScreens()
  }

  /// Payday, adjustments and mixed-basis totals, which the fixture account doesn't reach.
  @MainActor
  private func captureMoneyFixtureScreens() {
    let cards = makeApp(scenario: "design-review")
    cards.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "money"
    cards.launch()
    let markReceived = cards.buttons["Mark as received"].firstMatch
    XCTAssertTrue(markReceived.waitForExistence(timeout: defaultTimeout), cards.debugDescription)
    XCTAssertTrue(text(containingLabel: "Includes adjustments", in: cards).exists)
    attachAppStoreScreenshot(cards, name: "money-05-payday")
    markReceived.tap()
    XCTAssertTrue(cards.buttons["Received"].firstMatch.waitForExistence(timeout: defaultTimeout))
    attachAppStoreScreenshot(cards, name: "money-06-received")
    cards.terminate()

    let details = makeApp(scenario: "design-review")
    details.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "money-payroll"
    details.launch()
    let adjustments = details.buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", "Adjustments")
    )
    .firstMatch
    XCTAssertTrue(adjustments.waitForExistence(timeout: defaultTimeout), details.debugDescription)
    adjustments.tap()
    attachAppStoreScreenshot(details, name: "money-07-payroll-details")
    details.swipeUp()
    XCTAssertTrue(
      text(containingLabel: "Total estimate", in: details).waitForExistence(timeout: defaultTimeout)
    )
    XCTAssertTrue(text(containingLabel: "for jobs without", in: details).exists)
    attachAppStoreScreenshot(details, name: "money-08-payroll-total")
  }

  @MainActor
  func testAddScreenNamesItsModesAndSaveAction() {
    for (language, locale, singleTitle, saveTitle) in [
      ("en", "en_US", "Single", "Add"),
      ("nb", "nb_NO", "Enkel", "Legg til"),
    ] {
      let app = XCUIApplication()
      app.launchArguments = [
        "-ui-testing", "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
        "-defaultStartupTab", "home", "-AppleInterfaceStyle", "Dark", "-cachedTheme", "dark",
      ]
      app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "app-store-screenshots"
      app.launch()
      openAddShift(in: app)

      let singleMode = app.buttons["add-shift.mode.single"]
      XCTAssertTrue(singleMode.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      XCTAssertEqual(singleMode.label, singleTitle)
      XCTAssertTrue(singleMode.isSelected)
      XCTAssertTrue(singleMode.isHittable)
      let eventsMode = app.buttons["add-shift.mode.events"]
      XCTAssertTrue(eventsMode.exists)
      if abs(singleMode.frame.midY - eventsMode.frame.midY) < 1 {
        XCTAssertTrue(
          singleMode.staticTexts[singleTitle].exists,
          "The horizontal toolbar shows its selected mode name")
      }
      let save = app.buttons["add-shift.save"]
      XCTAssertTrue(save.exists, app.debugDescription)
      XCTAssertTrue(save.staticTexts[saveTitle].exists, "The save button shows its label")
      attachAppStoreScreenshot(app, name: "\(language)-add-single")

      if language == "en" {
        captureOvernightEventHint(app)
      }
      app.terminate()
    }
  }

  @MainActor
  private func captureOvernightEventHint(_ app: XCUIApplication) {
    app.buttons["add-shift.mode.events"].tap()
    let start = app.textFields["Start"]
    let end = app.textFields["End"]
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // The time fields sit below the event calendar.
    scrollUp(in: app.scrollViews.firstMatch)
    for _ in 0..<4 where !start.isHittable { scrollUp(in: app.scrollViews.firstMatch) }
    XCTAssertTrue(start.isHittable, app.debugDescription)
    // The saved draft can have empty times. Fill both fields first so the deletes below
    // clear one full time each instead of jumping back to the start field.
    if start.value as? String != "09:00" || end.value as? String != "17:00" {
      app.buttons.matching(NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*"))
        .firstMatch
        .tap()
    }
    // Four deletes empty "HH:mm"; a fifth would move focus back to the start field.
    let keyboard = app.keyboards.firstMatch
    let deleteKey = keyboard.keys.matching(NSPredicate(format: "label IN %@", ["Delete", "Slett"]))
      .firstMatch
    func enterTime(_ digits: String) {
      for _ in 0..<4 { deleteKey.tap() }
      for digit in digits { keyboard.keys[String(digit)].tap() }
    }
    let focused = NSPredicate(format: "hasKeyboardFocus == true")
    start.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    XCTAssertEqual(
      XCTWaiter.wait(
        for: [expectation(for: focused, evaluatedWith: start)], timeout: defaultTimeout),
      .completed)
    enterTime("2200")
    XCTAssertEqual(
      XCTWaiter.wait(
        for: [expectation(for: focused, evaluatedWith: end)], timeout: defaultTimeout),
      .completed)
    enterTime("0200")
    XCTAssertEqual(start.value as? String, "22:00")
    XCTAssertEqual(end.value as? String, "02:00")
    let hint = app.staticTexts["event.time-range-hint"]
    XCTAssertTrue(hint.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: defaultTimeout))
    attachAppStoreScreenshot(app, name: "en-add-event-overnight")
  }

  @MainActor
  func testScheduleRetapScrollsToTopThenGoesToToday() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "shifts", "-shiftsViewMode", "YES"]
    app.launch()
    let scheduleTab = navigationTab(named: "Schedule", in: app)
    XCTAssertTrue(scheduleTab.waitForExistence(timeout: 30), app.debugDescription)
    let currentMonth = app.buttons.matching(identifier: "month-header.title")
      .matching(
        NSPredicate(
          format: "label BEGINSWITH %@",
          Date.now.formatted(.dateTime.month(.wide).locale(Locale(identifier: "en_US"))))
      )
      .firstMatch
    XCTAssertTrue(currentMonth.waitForExistence(timeout: 30), app.debugDescription)

    app.buttons["Next month"].firstMatch.tap()
    XCTAssertTrue(currentMonth.waitForNonExistence(timeout: 5))
    scheduleTab.tap()
    // The first re-tap only scrolls the list, so the month stays the same.
    Thread.sleep(forTimeInterval: 1)
    XCTAssertFalse(currentMonth.exists)
    scheduleTab.tap()
    XCTAssertTrue(
      currentMonth.waitForExistence(timeout: defaultTimeout),
      "The second re-tap goes to today")
  }

  @MainActor
  func testSelectingADateKeepsTheAddLayoutStill() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home"]
    app.launch()
    openAddShift(in: app)
    let singleMode = app.buttons["add-shift.mode.single"]
    XCTAssertTrue(singleMode.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    singleMode.tap()
    let start = app.textFields["Start"]
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    // Set times so a selected date gets earnings and the change amount appears.
    if start.value as? String != "09:00" {
      app.buttons.matching(NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*"))
        .firstMatch
        .tap()
    }
    Thread.sleep(forTimeInterval: 1)
    let startTopBefore = start.frame.minY

    // The 23rd has no shift in the fixture, so selecting it adds to the total and shows the change.
    app.staticTexts["23"].firstMatch.tap()
    let change = text(containingLabel: "after tax", in: app)
    XCTAssertTrue(change.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    Thread.sleep(forTimeInterval: 1)
    XCTAssertEqual(
      start.frame.minY, startTopBefore, accuracy: 0.5,
      "Selecting a date must not move the rest of the Add screen")
    attachAppStoreScreenshot(app, name: "add-selected-date")
  }

  @MainActor
  func testProfileTabShowsSummaryAndRetapReturnsToRoot() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home"]
    app.launch()
    // Native tab navigation can be a bottom bar or a vertical rail.
    let profileTab = app.buttons.matching(
      NSPredicate(format: "label == %@ OR label ENDSWITH %@", "Profile", ", Profile")
    ).firstMatch
    XCTAssertTrue(profileTab.waitForExistence(timeout: 30), app.debugDescription)
    profileTab.tap()

    let card = app.buttons["settings.profile-card"]
    XCTAssertTrue(card.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(app.buttons["Done"].exists, "The profile tab has no sheet Done button")
    attachAppStoreScreenshot(app, name: "profile-tab")

    card.tap()
    XCTAssertTrue(card.waitForNonExistence(timeout: defaultTimeout))
    profileTab.tap()
    XCTAssertTrue(
      card.waitForExistence(timeout: defaultTimeout), "Re-tapping the tab returns to the root")
  }

  @MainActor
  func testJobsAndPayOpensFromTheProfileTab() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home"]
    app.launch()
    let profileTab = app.buttons.matching(
      NSPredicate(format: "label == %@ OR label ENDSWITH %@", "Profile", ", Profile")
    ).firstMatch
    XCTAssertTrue(profileTab.waitForExistence(timeout: 30), app.debugDescription)
    profileTab.tap()
    let jobsAndPay = app.buttons["Jobs & Pay"]
    for _ in 0..<4 where !jobsAndPay.isHittable { app.swipeUp() }
    jobsAndPay.tap()
    let job = app.cells.buttons.matching(NSPredicate(format: "label ENDSWITH %@", ", Default"))
      .firstMatch
    XCTAssertTrue(job.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    job.tap()
    let addChange = app.buttons["pay-history.add-change"]
    XCTAssertTrue(addChange.waitForExistence(timeout: 20), app.debugDescription)
    attachAppStoreScreenshot(app, name: "jobs-and-pay-from-profile")
  }

  @MainActor
  func testEmptyPastMonthCanAddAShiftAfterUsingEventMode() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home", "-shiftsViewMode", "YES"]
    app.launch()
    openAddShift(in: app)
    let eventsMode = app.buttons["add-shift.mode.events"]
    XCTAssertTrue(eventsMode.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    eventsMode.tap()
    XCTAssertTrue(eventsMode.isSelected)
    app.buttons["BackButton"].tap()
    XCTAssertTrue(eventsMode.waitForNonExistence(timeout: defaultTimeout))

    navigationTab(named: "Schedule", in: app).tap()
    let monthTitle = app.buttons["month-header.title"].firstMatch
    XCTAssertTrue(monthTitle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    monthTitle.tap()
    let previousYear = app.buttons["month-picker.year.previous"]
    XCTAssertTrue(previousYear.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    let yearsBack = Calendar(identifier: .gregorian).component(.year, from: Date()) - 2_025
    for _ in 0..<yearsBack {
      previousYear.tap()
    }
    app.buttons["month-picker.month.12"].tap()

    let addShift = app.buttons["schedule-empty.add-shift"]
    XCTAssertTrue(addShift.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(addShift.isHittable)
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = "Past month with an action to record a shift"
    attachment.lifetime = .keepAlways
    add(attachment)
    addShift.tap()

    let singleMode = app.buttons["add-shift.mode.single"]
    XCTAssertTrue(singleMode.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(singleMode.isSelected, "Add shift must leave the previous event mode")
    XCTAssertTrue(monthTitle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(monthTitle.label, "December, 2025")
  }

  @MainActor
  func testAddDraftRefreshesWorkplaceAfterEditingSettings() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home"]
    app.launch()
    openAddShift(in: app)
    let jobPicker = app.buttons["add-shift.job-picker"]
    XCTAssertTrue(jobPicker.waitForExistence(timeout: defaultTimeout))
    XCTAssertTrue(jobPicker.label.contains("Nord"))
    let recentTime = app.buttons.matching(
      NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*")
    )
    .firstMatch
    XCTAssertTrue(recentTime.waitForExistence(timeout: defaultTimeout))
    if app.textFields["Start"].value as? String != "09:00" {
      recentTime.tap()
    }
    jobPicker.tap()
    app.buttons["Jobs & Pay"].tap()
    renameNordWorkplace(in: app, to: "Updated workplace")

    // The workplace detail sheet dismisses with the standard pull-down gesture.
    app.navigationBars.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(
        forDuration: 0.1,
        thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)))
    let done = app.buttons["Done"]
    XCTAssertTrue(done.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    done.tap()

    XCTAssertTrue(jobPicker.waitForExistence(timeout: defaultTimeout))
    XCTAssertTrue(jobPicker.label.contains("Updated workplace"), app.debugDescription)
    XCTAssertEqual(app.textFields["Start"].value as? String, "09:00")
    XCTAssertEqual(app.textFields["End"].value as? String, "17:00")
  }

  /// Opens the Nord workplace from the jobs list and renames it.
  @MainActor
  private func renameNordWorkplace(in app: XCUIApplication, to newName: String) {
    // Skip the Add sheet's own job chip, which stays in the hierarchy under this sheet.
    let workplace = app.buttons.matching(
      NSPredicate(format: "identifier != 'add-shift.job-picker'")
    )
    .containing(.staticText, identifier: "Nord").firstMatch
    XCTAssertTrue(workplace.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    workplace.tap()
    let edit = app.buttons["Edit job"]
    XCTAssertTrue(edit.waitForExistence(timeout: defaultTimeout))
    edit.tap()
    let name = app.textFields["Job name"]
    XCTAssertTrue(name.waitForExistence(timeout: defaultTimeout))
    name.tap()
    name.typeText(
      String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4) + newName)
    app.buttons["Save"].tap()
    XCTAssertTrue(edit.waitForExistence(timeout: defaultTimeout))
  }

  @MainActor
  func testAddShiftAutoAdvanceKeepsKeyboardVisible() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home"]
    app.launchEnvironment["TIDEX_TEST_KEYBOARD"] = "1"
    app.launch()
    openAddShift(in: app)

    let start = app.textFields["Start"]
    let end = app.textFields["End"]
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout))
    if start.value as? String != "09:00" || end.value as? String != "17:00" {
      app.buttons.matching(NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*"))
        .firstMatch
        .tap()
    }
    let hides = app.staticTexts["ui-testing.keyboard-hide-count"]
    start.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    start.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2))
    XCTAssertEqual(start.value as? String, "09")
    let hidesBeforeAdvance = hides.label
    app.typeText("30")
    XCTAssertEqual(start.value as? String, "09:30")
    XCTAssertTrue(app.keyboards.firstMatch.exists)
    XCTAssertEqual(hides.label, hidesBeforeAdvance, "Auto-advance must not dismiss the keyboard")

    app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2) + "30")
    XCTAssertEqual(end.value as? String, "17:30")
    XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: defaultTimeout))
    XCTAssertEqual(Int(hides.label), (Int(hidesBeforeAdvance) ?? 0) + 1)
  }

  @MainActor
  func testTimeInputInvalidEditClearsSavedValueAndCanBeCorrected() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "time-input"
    app.launch()

    let start = app.textFields.element(boundBy: 0)
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout))
    let save = app.buttons["Save"]
    XCTAssertTrue(save.isEnabled)
    start.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    start.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2))
    XCTAssertEqual(start.value as? String, "09")
    XCTAssertFalse(save.isEnabled, "An incomplete time must not retain the previous saved value")
    start.typeText("99")
    XCTAssertEqual(start.value as? String, "09:99")
    XCTAssertFalse(save.isEnabled, "Invalid minutes must not leave the previous time ready to save")
    XCTAssertTrue(app.staticTexts["Enter a valid time (HH:mm)."].exists)
    let invalidTime = XCTAttachment(screenshot: app.screenshot())
    invalidTime.name = "Invalid time with correction guidance"
    invalidTime.lifetime = .keepAlways
    add(invalidTime)
    start.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2) + "30")
    XCTAssertEqual(start.value as? String, "09:30")
    XCTAssertTrue(save.isEnabled)
  }

  @MainActor
  func testTypingOverACompleteTimeReplacesIt() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "time-input"
    app.launch()

    let start = app.textFields.element(boundBy: 0)
    let end = app.textFields.element(boundBy: 1)
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout))
    start.tap()
    start.typeText("2145")
    XCTAssertEqual(start.value as? String, "21:45")
    app.typeText("0600")
    XCTAssertEqual(end.value as? String, "06:00")
    XCTAssertEqual(start.value as? String, "21:45")
  }

  @MainActor
  func testTimeInputCompletesPartialTimeWhenFocusMoves() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "time-input"
    app.launch()

    let start = app.textFields["Start"]
    let end = app.textFields["End"]
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout))
    start.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    start.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2) + "3")
    XCTAssertFalse(app.buttons["Save"].isEnabled)
    end.tap()
    XCTAssertEqual(start.value as? String, "09:30")
    XCTAssertTrue(app.buttons["Save"].isEnabled)
  }

  @MainActor
  func testTimeInputControlsFitAtAccessibilitySize() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "time-input-accessibility"
    app.launch()

    let start = app.textFields.element(boundBy: 0)
    let end = app.textFields.element(boundBy: 1)
    XCTAssertTrue(end.waitForExistence(timeout: defaultTimeout))
    XCTAssertEqual(start.label, "Start")
    XCTAssertEqual(end.label, "End")
    for field in [start, end] {
      XCTAssertGreaterThanOrEqual(field.frame.minX, app.frame.minX + 16)
      XCTAssertLessThanOrEqual(field.frame.maxX, app.frame.maxX - 16)
      XCTAssertTrue(field.isHittable)
    }
    XCTAssertGreaterThan(end.frame.minY, start.frame.maxY)
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = "Time input with accessibility text size"
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  @MainActor
  func testShiftEditorKeepsInvalidDraftWhenSwipedDown() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "shift-editor"
    app.launch()
    app.buttons["Edit"].tap()

    let start = app.textFields["Start"]
    XCTAssertTrue(start.waitForExistence(timeout: defaultTimeout))
    start.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    start.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2) + "99")
    XCTAssertEqual(start.value as? String, "09:99")
    XCTAssertFalse(app.buttons["Save"].isEnabled)

    let navigationBar = app.navigationBars.firstMatch
    navigationBar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(
        forDuration: 0.1,
        thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85)))
    XCTAssertTrue(
      app.buttons["Cancel"].exists, "Invalid edits must survive a sheet dismissal gesture")
    XCTAssertEqual(start.value as? String, "09:99")
    app.buttons["Cancel"].tap()
    XCTAssertFalse(start.exists)
    XCTAssertTrue(app.buttons["Done"].exists, "Cancel must still allow leaving the editor")
  }

  @MainActor
  func testRecentTimePresetHasAccessibleTapTargetAndSelection() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "time-input"
    app.launch()

    let preset = app.buttons.matching(
      NSPredicate(format: "label MATCHES %@", "[^,]*09:00[^,]*17:00[^,]*")
    )
    .firstMatch
    XCTAssertTrue(preset.waitForExistence(timeout: defaultTimeout))
    XCTAssertGreaterThanOrEqual(preset.frame.height, 44)
    XCTAssertTrue(preset.isSelected)
    preset.tap()
    XCTAssertFalse(app.buttons["Save"].isEnabled)
    XCTAssertFalse(preset.isSelected)
    preset.tap()
    XCTAssertTrue(app.buttons["Save"].isEnabled)
    XCTAssertTrue(preset.isSelected)
  }

  @MainActor
  func testLoginProviderScreenCanScrollToEmailAtAccessibilitySize() {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "login-accessibility"
    app.launch()

    let revealEmail = app.buttons[AccessibilityID.loginRevealEmail]
    XCTAssertTrue(revealEmail.waitForExistence(timeout: defaultTimeout))
    let createAccount = app.buttons[AccessibilityID.loginCreateAccount]
    let forgotPassword = app.buttons[AccessibilityID.loginForgotPassword]
    let scrollView = app.scrollViews.firstMatch
    for _ in 0..<8 {
      if forgotPassword.isHittable && app.frame.contains(forgotPassword.frame) { break }
      scrollView.swipeUp()
    }

    XCTAssertTrue(revealEmail.isHittable, "Email sign-in must be reachable with large text")
    XCTAssertGreaterThan(revealEmail.frame.height, 50, "Email sign-in must grow to fit its label")
    XCTAssertTrue(createAccount.isHittable && app.frame.contains(createAccount.frame))
    XCTAssertTrue(forgotPassword.isHittable && app.frame.contains(forgotPassword.frame))
    XCTAssertGreaterThan(createAccount.frame.height, 44)
    XCTAssertGreaterThan(forgotPassword.frame.height, 44)
    XCTAssertGreaterThanOrEqual(forgotPassword.frame.minY, createAccount.frame.maxY)
    let screenshot = XCTAttachment(screenshot: app.screenshot())
    screenshot.name = "Login footer at largest accessibility text size"
    screenshot.lifetime = .keepAlways
    add(screenshot)
    revealEmail.tap()
    XCTAssertTrue(
      app.textFields[AccessibilityID.loginEmailOrPhone].waitForExistence(timeout: defaultTimeout),
      "Opening email sign-in should render the input form"
    )
  }

  private struct TerminologyLabels {
    let language: String
    let locale: String
    let login: String
    let signup: String
    let payoutDetails: String
    let schedule: String
    let jobsAndPay: String
    let manageJobs: String
    let defaultJob: String
  }

  @MainActor
  func testTerminologyScreens() {
    for labels in [
      TerminologyLabels(
        language: "en", locale: "en_US", login: "Log in", signup: "Create account",
        payoutDetails: "Payout details", schedule: "Schedule",
        jobsAndPay: "Jobs & Pay", manageJobs: "Manage jobs", defaultJob: "Default job"),
      TerminologyLabels(
        language: "nb", locale: "nb_NO", login: "Logg inn", signup: "Opprett konto",
        payoutDetails: "Utbetalingsdetaljer", schedule: "Vaktplan",
        jobsAndPay: "Jobber og lønn", manageJobs: "Administrer jobber", defaultJob: "Standardjobb"),
    ] {
      captureTerminologyScreens(labels)
    }
  }

  @MainActor
  private func captureTerminologyScreens(_ labels: TerminologyLabels) {
    let language = labels.language
    let localeArguments = [
      "-ui-testing", "-AppleLanguages", "(\(language))", "-AppleLocale", labels.locale,
    ]
    for (screen, heading) in [("login", labels.login), ("signup", labels.signup)] {
      let app = XCUIApplication()
      app.launchArguments = localeArguments
      app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "design-review"
      app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = screen
      app.launch()
      let title = app.staticTexts[heading].firstMatch
      XCTAssertTrue(title.waitForExistence(timeout: defaultTimeout), app.debugDescription)
      attachAppStoreScreenshot(app, name: "\(language)-\(screen)")
      app.terminate()
    }
    captureTerminologyAppScreens(labels, localeArguments: localeArguments)
  }

  @MainActor
  private func captureTerminologyAppScreens(
    _ labels: TerminologyLabels, localeArguments: [String]
  ) {
    let language = labels.language
    let app = XCUIApplication()
    app.launchArguments = localeArguments + ["-defaultStartupTab", "home"]
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = "app-store-screenshots"
    app.launch()
    let payout = app.staticTexts[language == "en" ? "Next payout" : "Neste utbetaling"]
    XCTAssertTrue(payout.waitForExistence(timeout: 30), app.debugDescription)
    payout.tap()
    let details = app.navigationBars[labels.payoutDetails]
    XCTAssertTrue(details.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    attachAppStoreScreenshot(app, name: "\(language)-payout-details")
    app.buttons[language == "en" ? "Done" : "Ferdig"].tap()

    let schedule = app.buttons[labels.schedule].firstMatch
    XCTAssertTrue(schedule.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    schedule.tap()
    attachAppStoreScreenshot(app, name: "\(language)-schedule-tab")

    openAddShift(in: app)
    let jobPicker = app.buttons["add-shift.job-picker"]
    XCTAssertTrue(jobPicker.waitForExistence(timeout: 30), app.debugDescription)
    jobPicker.tap()
    app.buttons[labels.jobsAndPay].tap()
    XCTAssertTrue(
      app.navigationBars[labels.manageJobs].waitForExistence(timeout: defaultTimeout),
      app.debugDescription)
    attachAppStoreScreenshot(app, name: "\(language)-manage-jobs")
    // The job picker behind the sheet also contains "Nord", so match the row label.
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Nord, ")).firstMatch.tap()
    let defaultJob = app.staticTexts[labels.defaultJob]
    XCTAssertTrue(defaultJob.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<6 where !defaultJob.isHittable { app.swipeUp() }
    XCTAssertTrue(defaultJob.isHittable, app.debugDescription)
    attachAppStoreScreenshot(app, name: "\(language)-job-actions")
    app.terminate()
  }

  @MainActor
  func testFriendsChatScenarioRendersThread() {
    let app = makeApp(scenario: "friends-chat")
    app.launch()

    assertExists(
      staticText(withExactLabel: seededIncomingMessage, in: app),
      in: app,
      timeout: defaultTimeout,
      message: "Expected seeded incoming message to render"
    )
    assertExists(
      waitForComposerInput(in: app, timeout: defaultTimeout),
      in: app,
      timeout: 0,
      message: "Expected chat composer text field to render"
    )
  }

  @MainActor
  func testFriendsChatScenarioCanSendMessage() {
    let app = makeApp(scenario: "friends-chat")
    app.launch()

    assertExists(
      staticText(withExactLabel: seededIncomingMessage, in: app),
      in: app,
      timeout: defaultTimeout,
      message: "Expected seeded incoming message before sending"
    )

    let composer = waitForComposerInput(in: app, timeout: defaultTimeout)
    assertExists(
      composer,
      in: app,
      timeout: 0,
      message: "Expected chat composer text field before sending"
    )

    composer.tap()
    composer.typeText(sentMessageText)

    let sendButton = sendButton(in: app)
    assertExists(
      sendButton,
      in: app,
      timeout: defaultTimeout,
      message: "Expected send button before submitting message"
    )
    sendButton.tap()

    XCTAssertTrue(
      waitForComposerToClear(in: app, timeout: defaultTimeout),
      "Expected composer to clear after submitting message"
    )
    assertExists(
      staticText(withExactLabel: sentMessageText, in: app),
      in: app,
      timeout: defaultTimeout,
      message: "Expected the sent message to show in the thread"
    )
  }

  @MainActor
  func testFriendsChatReplyScenarioCanDismissReplyBanner() {
    let app = makeApp(scenario: "friends-chat-reply")
    app.launch()

    assertExists(
      staticText(withExactLabel: seededIncomingMessage, in: app),
      in: app,
      timeout: defaultTimeout,
      message: "Expected seeded incoming message before dismissing reply mode"
    )

    let cancelButton = replyCancelButton(in: app)
    assertExists(
      cancelButton,
      in: app,
      timeout: defaultTimeout,
      message: "Expected reply cancel button to render"
    )
    cancelButton.tap()

    XCTAssertFalse(cancelButton.waitForExistence(timeout: 1), "Expected reply banner to dismiss")
  }

  @MainActor
  func testFriendsChatReplyScenarioKeepsReplyBannerVisibleWhenAttachmentDrawerOpens() {
    let app = makeApp(scenario: "friends-chat-reply")
    app.launch()

    assertExists(
      staticText(withExactLabel: seededIncomingMessage, in: app),
      in: app,
      timeout: defaultTimeout,
      message: "Expected seeded incoming message before opening attachments"
    )

    let cancelButton = replyCancelButton(in: app)
    assertExists(
      cancelButton,
      in: app,
      timeout: defaultTimeout,
      message: "Expected reply cancel button to render before opening attachments"
    )

    let attachmentToggle = attachmentToggleButton(in: app)
    assertExists(
      attachmentToggle,
      in: app,
      timeout: defaultTimeout,
      message: "Expected attachment toggle button to render"
    )
    attachmentToggle.tap()

    assertExists(
      cancelButton,
      in: app,
      timeout: defaultTimeout,
      message: "Expected reply banner to remain visible when attachment drawer opens"
    )
  }

  @MainActor
  func testFriendsScreensStateTheirConsequences() {
    let cards = makeFriendsDesignApp(view: "cards")
    cards.launch()
    assertExists(
      text(containingLabel: "Ella was notified", in: cards), in: cards, timeout: defaultTimeout,
      message: "Expected the screenshot bubble to say who was notified")
    assertExists(
      text(containingLabel: "the next day", in: cards), in: cards, timeout: 0,
      message: "Expected an overnight end time to read as ending the next day")
    attachAppStoreScreenshot(cards, name: "friends-cards")
    cards.terminate()

    let timeZoneCards = makeFriendsDesignApp(view: "cards")
    timeZoneCards.launchEnvironment["TIDEX_DESIGN_FRIENDS_TIME_ZONE"] = "1"
    timeZoneCards.launch()
    assertExists(
      text(containingLabel: "Your time", in: timeZoneCards), in: timeZoneCards,
      timeout: defaultTimeout, message: "Expected converted clocks to be read as the viewer's")
    var utc = Calendar(identifier: .gregorian)
    utc.timeZone = .gmt
    let start = utc.startOfDay(for: .now).addingTimeInterval(5 * 3_600)
    let clockFormatter = DateFormatter()
    clockFormatter.locale = Locale(identifier: "en")
    clockFormatter.timeZone = .current
    clockFormatter.dateFormat = "HH:mm"
    let viewerClock = clockFormatter.string(from: start)
    assertExists(
      text(containingLabel: viewerClock, in: timeZoneCards), in: timeZoneCards,
      timeout: defaultTimeout, message: "Expected the actual shift instant in the viewer's zone")
    attachAppStoreScreenshot(timeZoneCards, name: "friends-cards-time-zones")
    timeZoneCards.terminate()

    assertFriendScheduleShowsEitherClock()

    let addFriend = makeFriendsDesignApp(view: "add-friend")
    addFriend.launch()
    assertExists(
      text(containingLabel: "see your shifts right away", in: addFriend),
      in: addFriend, timeout: defaultTimeout,
      message: "Expected the add friend form to say sharing starts right away")
    attachAppStoreScreenshot(addFriend, name: "friends-add-friend")
    addFriend.terminate()

    let profile = makeFriendsDesignApp(view: "profile")
    profile.launch()
    assertExists(
      text(containingLabel: "Move to bottom only changes the order", in: profile),
      in: profile, timeout: defaultTimeout,
      message: "Expected the profile to explain Move to bottom and Hide")
    attachAppStoreScreenshot(profile, name: "friends-profile")
  }

  @MainActor
  func testFriendsChatDeleteAsksBeforeDeletingForEveryone() {
    let chat = makeApp(scenario: "friends-chat")
    chat.launch()
    let outgoing = staticText(withExactLabel: "Earlier outgoing message", in: chat)
    assertExists(
      outgoing, in: chat, timeout: defaultTimeout, message: "Expected the outgoing message")
    outgoing.press(forDuration: 1)
    let deleteAction = text(containingLabel: "Delete for everyone", in: chat)
    assertExists(
      deleteAction, in: chat, timeout: defaultTimeout,
      message: "Expected the message menu to say delete removes it for everyone")
    attachAppStoreScreenshot(chat, name: "friends-chat-menu")
    deleteAction.tap()
    assertExists(
      text(containingLabel: "Delete this message for everyone?", in: chat), in: chat,
      timeout: defaultTimeout, message: "Expected a delete confirmation")
    attachAppStoreScreenshot(chat, name: "friends-chat-delete-confirm")
    // iPhone confirmation dialogs may drop the Cancel button, so fall back to tapping outside.
    if chat.buttons[commonCancelLabel].waitForExistence(timeout: 1) {
      chat.buttons[commonCancelLabel].firstMatch.tap()
    } else {
      chat.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.05)).tap()
    }
    assertExists(
      outgoing, in: chat, timeout: defaultTimeout,
      message: "Expected the message to remain after cancelling")
  }

  @MainActor
  func testFriendsChatDeleteConfirmRemovesMessage() {
    let chat = makeApp(scenario: "friends-chat")
    chat.launch()
    let outgoing = staticText(withExactLabel: "Earlier outgoing message", in: chat)
    assertExists(
      outgoing, in: chat, timeout: defaultTimeout, message: "Expected the outgoing message")
    outgoing.press(forDuration: 1)
    let deleteAction = text(containingLabel: "Delete for everyone", in: chat)
    assertExists(
      deleteAction, in: chat, timeout: defaultTimeout, message: "Expected the message menu")
    deleteAction.tap()
    let confirm = chat.buttons.matching(
      NSPredicate(format: "label CONTAINS %@", "Delete for everyone")
    ).firstMatch
    assertExists(
      confirm, in: chat, timeout: defaultTimeout, message: "Expected the destructive confirm button"
    )
    confirm.tap()
    XCTAssertTrue(
      outgoing.waitForNonExistence(timeout: defaultTimeout),
      "Expected the message to be deleted after confirming")
  }

  /// A friend's 05:00 shift in another zone sits on the viewer's day and clock, moves back to
  /// the recorded ones with Their time, and its details name both.
  @MainActor
  private func assertFriendScheduleShowsEitherClock() {
    let reference = DateComponents(
      calendar: Calendar(identifier: .gregorian), timeZone: .current, year: 2_026, month: 9,
      day: 10
    ).date
    let scheduleZone = ["Europe/London", "Asia/Tokyo"].compactMap { TimeZone(identifier: $0) }
      .first {
        $0.secondsFromGMT(for: reference ?? .now)
          != TimeZone.current.secondsFromGMT(for: reference ?? .now)
      }
    guard
      let start = DateComponents(
        calendar: Calendar(identifier: .gregorian), timeZone: scheduleZone, year: 2_026,
        month: 9, day: 10, hour: 5
      ).date
    else { return XCTFail("Expected a schedule zone that differs from the viewer's") }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US")
    formatter.dateFormat = "EEEE, MMMM d,"
    let viewerDay = formatter.string(from: start)
    formatter.dateFormat = "HH:mm"
    let viewerClock = formatter.string(from: start)

    let schedule = makeFriendsDesignApp(view: "schedule")
    schedule.launchEnvironment["TIDEX_DESIGN_FRIENDS_TIME_ZONE"] = "1"
    schedule.launchArguments += ["-shiftsViewMode", "NO"]
    schedule.launch()
    func day(_ prefix: String, showing clock: String) -> XCUIElement {
      schedule.descendants(matching: .any).matching(
        NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", prefix, clock)
      ).firstMatch
    }
    assertExists(
      day(viewerDay, showing: viewerClock), in: schedule, timeout: defaultTimeout,
      message: "Expected the shift on the viewer's day at \(viewerClock)")
    XCTAssertTrue(schedule.buttons["Your time"].isSelected)
    attachAppStoreScreenshot(schedule, name: "friends-schedule-your-time")

    day(viewerDay, showing: viewerClock).tap()
    schedule.buttons["Details"].tap()
    let friendClock = schedule.descendants(matching: .any).matching(
      NSPredicate(
        format: "label CONTAINS %@ AND label CONTAINS %@", "Ella's time", "05:00 – 13:00")
    ).firstMatch
    assertExists(
      friendClock, in: schedule, timeout: defaultTimeout,
      message: "Expected the details to name the friend beside their recorded time")
    attachAppStoreScreenshot(schedule, name: "friends-schedule-details-your-time")
    schedule.buttons["Done"].tap()
    day(viewerDay, showing: viewerClock).tap()

    schedule.buttons["Ella's time"].tap()
    let recordedDay = day("Thursday, September 10,", showing: "05:00")
    assertExists(
      recordedDay, in: schedule, timeout: defaultTimeout,
      message: "Expected the shift on its recorded day at 05:00")
    attachAppStoreScreenshot(schedule, name: "friends-schedule-their-time")

    recordedDay.tap()
    schedule.buttons["Details"].tap()
    let details = schedule.descendants(matching: .any).matching(
      NSPredicate(
        format: "label CONTAINS %@ AND label CONTAINS %@ AND label CONTAINS %@",
        "05:00 – 13:00", "Your time", viewerClock)
    ).firstMatch
    assertExists(
      details, in: schedule, timeout: defaultTimeout,
      message: "Expected the details to lead with the recorded time and name the viewer's")
    attachAppStoreScreenshot(schedule, name: "friends-schedule-details")
    schedule.terminate()
  }

  private func makeFriendsDesignApp(view: String) -> XCUIApplication {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "friends"
    app.launchEnvironment["TIDEX_DESIGN_FRIENDS_VIEW"] = view
    return app
  }

  @MainActor
  private func scrollUp(in element: XCUIElement) {
    element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
      .press(
        forDuration: 0.05,
        thenDragTo: element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)))
  }

  @MainActor
  private func navigationTab(named title: String, in app: XCUIApplication) -> XCUIElement {
    let bottomTab = app.tabBars.buttons[title]
    return bottomTab.exists ? bottomTab : app.buttons[title].firstMatch
  }

  /// Finds a tab by position, for screenshot locales whose tab titles differ.
  /// Floating and vertical tab bars may expose the symbol on the image, not the button.
  @MainActor
  private func localizedTab(at index: Int, symbol: String, in app: XCUIApplication) -> XCUIElement {
    let tabBar = app.tabBars.firstMatch
    if tabBar.waitForExistence(timeout: 2) { return tabBar.buttons.element(boundBy: index) }
    // The iPad tab bar at the top names each button by its symbol instead of an image inside it.
    let tagged = app.buttons[symbol].firstMatch
    return tagged.waitForExistence(timeout: 2)
      ? tagged : app.buttons.containing(.image, identifier: symbol).firstMatch
  }

  /// The month amount at the top of Stats, which only the Stats tab shows.
  private func statsHero(in app: XCUIApplication) -> XCUIElement {
    app.descendants(matching: .any)["stats.hero.amount"]
  }

  /// Opens the Add screen from the plus button beside the month picker.
  @MainActor
  private func openAddShift(in app: XCUIApplication) {
    let add = app.buttons["month-accessory.add-shift"]
    XCTAssertTrue(add.waitForExistence(timeout: 30), app.debugDescription)
    add.tap()
  }

  private func launchOvertimeEditor(_ screen: String) -> XCUIApplication {
    let app = makeApp(scenario: "design-review")
    app.launchArguments += ["-cachedTheme", "dark"]
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = screen
    app.launch()
    return app
  }

  /// Replaces the weekly overtime hours and closes the keyboard, which commits the number.
  private func typeOvertimeHours(_ hours: String, in app: XCUIApplication) {
    let field = app.textFields["pay-settings.overtime-threshold"]
    for _ in 0..<4 where !field.isHittable { app.swipeUp() }
    // The number is right-aligned, so a tap at the trailing edge puts the cursor after it.
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 6) + hours)
    app.toolbars.buttons["Done"].firstMatch.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: defaultTimeout))
  }

  private func makeApp(scenario: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments += ["-ui-testing", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
    app.launchEnvironment["TIDEX_UI_TEST_SCENARIO"] = scenario
    return app
  }

  private func staticText(withExactLabel label: String, in app: XCUIApplication) -> XCUIElement {
    app.staticTexts.matching(NSPredicate(format: "label == %@", label)).firstMatch
  }

  /// A Toggle's element spans its whole row, and a tap at its centre lands on the label, so tap
  /// the switch itself. A tap while the screen is still settling can be dropped, so wait for the
  /// value to change and tap again if it did not.
  private func flip(_ toggle: XCUIElement) {
    let control = toggle.switches.firstMatch
    let target = control.exists ? control : toggle
    let before = toggle.value as? String ?? ""
    let changed = NSPredicate(format: "value != %@", before)
    for _ in 0..<3 {
      target.tap()
      let flipped = XCTNSPredicateExpectation(predicate: changed, object: toggle)
      if XCTWaiter.wait(for: [flipped], timeout: 2) == .completed { return }
    }
    XCTFail("\(toggle.identifier) stayed \(before)")
  }

  private func text(containingLabel label: String, in app: XCUIApplication) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", label))
      .firstMatch
  }

  private func sendButton(in app: XCUIApplication) -> XCUIElement {
    let identifiedButton = app.buttons[AccessibilityID.sendButton]
    if identifiedButton.exists {
      return identifiedButton
    }

    let labeledButton = app.buttons[sendButtonLabel]
    if labeledButton.exists {
      return labeledButton
    }

    return identifiedButton
  }

  private func replyCancelButton(in app: XCUIApplication) -> XCUIElement {
    let identifiedButton = app.buttons[AccessibilityID.replyCancelButton]
    if identifiedButton.exists {
      return identifiedButton
    }

    let labeledButton = app.buttons["Cancel"]
    if labeledButton.exists {
      return labeledButton
    }

    return identifiedButton
  }

  private func attachmentToggleButton(in app: XCUIApplication) -> XCUIElement {
    let candidates = [
      app.buttons[AccessibilityID.attachmentToggleButton],
      app.buttons["Open attachments"],
      app.buttons["Close attachments"],
      app.otherElements[AccessibilityID.attachmentToggleButton],
      app.descendants(matching: .any)
        .matching(identifier: AccessibilityID.attachmentToggleButton)
        .firstMatch,
      app.descendants(matching: .button)
        .matching(
          NSPredicate(format: "label == %@ OR label == %@", "Open attachments", "Close attachments")
        )
        .firstMatch,
    ]

    return candidates.first(where: \.exists)
      ?? app.descendants(matching: .any)[AccessibilityID.attachmentToggleButton]
  }

  private func waitForComposerInput(
    in app: XCUIApplication,
    timeout: TimeInterval
  ) -> XCUIElement {
    let deadline = Date().addingTimeInterval(timeout)

    while Date() < deadline {
      if let errorElement = uiTestingError(in: app) {
        XCTFail("UI test host failed to render: \(errorElement.label)")
        return errorElement
      }

      let candidates = [
        app.descendants(matching: .any)[AccessibilityID.composerTextField],
        app.textViews[composerPlaceholder],
        app.textFields[composerPlaceholder],
        app.textViews.firstMatch,
        app.textFields.firstMatch,
      ]

      if let matchingElement = candidates.first(where: \.exists) {
        return matchingElement
      }

      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }

    return app.descendants(matching: .any)[AccessibilityID.composerTextField]
  }

  private func waitForComposerToClear(
    in app: XCUIApplication,
    timeout: TimeInterval
  ) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)

    while Date() < deadline {
      let composer = waitForComposerInput(in: app, timeout: 0.5)
      let value = composer.value as? String

      if value == nil || value == composerPlaceholder || value?.isEmpty == true {
        return true
      }

      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }

    return false
  }

  private func uiTestingError(in app: XCUIApplication) -> XCUIElement? {
    let errorElement = app.descendants(matching: .any)[AccessibilityID.uiTestingError]
    return errorElement.exists ? errorElement : nil
  }

  private func assertExists(
    _ element: XCUIElement,
    in app: XCUIApplication,
    timeout: TimeInterval,
    message: String
  ) {
    guard element.waitForExistence(timeout: timeout) else {
      let screenshot = XCUIScreen.main.screenshot()
      let screenshotAttachment = XCTAttachment(screenshot: screenshot)
      screenshotAttachment.name = "UI Test Failure Screenshot"
      screenshotAttachment.lifetime = .keepAlways
      add(screenshotAttachment)

      let hierarchyAttachment = XCTAttachment(string: app.debugDescription)
      hierarchyAttachment.name = "UI Hierarchy"
      hierarchyAttachment.lifetime = .keepAlways
      add(hierarchyAttachment)

      XCTFail(message)
      return
    }
  }
}
