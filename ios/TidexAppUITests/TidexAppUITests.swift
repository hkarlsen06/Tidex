import XCTest

@MainActor
final class TidexAppUITests: XCTestCase {
  private enum AccessibilityID {
    static let composerTextField = "friends-thread-composer.text-field"
    static let sendButton = "friends-thread-composer.send-button"
    static let replyCancelButton = "friends-thread-composer.reply-cancel"
    static let attachmentToggleButton = "friends-thread-composer.attachment-toggle"
    static let uiTestingError = "ui-testing.error"
    static let loginRevealEmail = "login.reveal-email"
    static let loginEmailOrPhone = "login.email-or-phone"
    static let loginCreateAccount = "login.create-account"
    static let loginForgotPassword = "login.forgot-password"
  }

  private let defaultTimeout: TimeInterval = 15
  private let composerPlaceholder = "Message"
  private let sendButtonLabel = "Send message"
  private let sentMessageText = "UI test send"
  private let commonCancelLabel = "Cancel"

  override internal func setUpWithError() throws {
    continueAfterFailure = false
  }

  /// Drags the wage slider to its top end and returns the wage the screen then shows. XCTest
  /// can stop a drag a step short of the end, so callers compare the saved wage with this one.
  @MainActor
  private func raiseWage(with slider: XCUIElement, in app: XCUIApplication) throws -> Double {
    slider.adjust(toNormalizedSliderPosition: 1)
    let label = app.staticTexts["pay-settings.hourly-wage"].firstMatch.label
    let number = try XCTUnwrap(label.range(of: "[0-9]+\\.[0-9]{2}", options: .regularExpression))
    let wage = try XCTUnwrap(Double(label[number]))
    XCTAssertGreaterThan(wage, 500, label)
    return wage
  }

  /// Three wage changes on one Jobs & Pay screen: the wage alone, the wage with tax, and a
  /// correction of a scheduled entry. Each must save from the right day and keep the rest.
  @MainActor
  func testWageChangesSaveFromTheRightDayAndKeepTheOtherSettings() throws {
    let app = makeApp(scenario: "design-review")
    app.launchEnvironment["TIDEX_DESIGN_SCREEN"] = "pay-settings-review"
    app.launch()
    let wage = app.buttons["pay-settings.current.wage"]
    XCTAssertTrue(wage.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    wage.tap()
    openChange(in: app)
    let slider = app.sliders.firstMatch
    XCTAssertTrue(slider.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertFalse(app.switches["pay-settings.tax-toggle"].exists, "Only the wage is edited")
    for _ in 0..<3 where !slider.isHittable { app.swipeUp() }
    let wageAlone = try raiseWage(with: slider, in: app)
    savePayChange(in: app, expecting: "create|\(wageAlone)|2026-11-15|20.0")

    let add = app.buttons["pay-history.add-change"]
    for _ in 0..<3 where !add.isHittable { app.swipeUp() }
    add.tap()
    let wageItem = app.buttons["pay-change.wage"]
    XCTAssertTrue(wageItem.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    wageItem.tap()
    app.buttons["pay-change.tax"].tap()
    app.buttons["pay-change.continue"].tap()
    let help = text(containingLabel: "get the new pay", in: app)
    XCTAssertTrue(help.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(help.label.contains("The new tax applies from the payout on"), help.label)
    for _ in 0..<3 where !slider.isHittable { app.swipeUp() }
    let wageWithTax = try raiseWage(with: slider, in: app)
    let preset = app.buttons["25%"]
    for _ in 0..<6 where !preset.isHittable { app.swipeUp() }
    preset.tap()
    // Sunday 15 November was paid on the 13th, so a tax change starts the day after that payday.
    savePayChange(in: app, expecting: "create|\(wageWithTax)|2026-11-16|25.0")

    let scheduled = app.buttons["pay-history.period.future"]
    for _ in 0..<4 where !scheduled.isHittable { app.swipeUp() }
    XCTAssertTrue(
      scheduled.label.contains("200") && scheduled.label.contains("250"), scheduled.label)
    scheduled.tap()
    let correct = app.buttons["pay-history.entry.correct"]
    XCTAssertTrue(correct.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    for _ in 0..<4 where !correct.isHittable { app.swipeUp() }
    correct.tap()
    let impact = app.staticTexts["pay-editor.correction-impact"]
    XCTAssertTrue(impact.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(impact.label.contains("4 shifts from December 1, 2026."), impact.label)
    for _ in 0..<6 where !preset.isHittable { app.swipeUp() }
    preset.tap()
    savePayChange(in: app, expecting: "update:future|250.0|2026-12-01|25.0")
  }

  /// Saves the open editor and waits until it closes with `result` as what it wrote.
  @MainActor
  private func savePayChange(in app: XCUIApplication, expecting result: String) {
    let save = app.buttons["Save"]
    save.tap()
    XCTAssertTrue(save.waitForNonExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(app.staticTexts["pay-history.saved-result"].label, result)
  }

  @MainActor
  func testPaydayAndPayPeriodChangesStartFromTheChosenPeriod() {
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

    let row = app.buttons["pay-settings.current.pay-period"]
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
    // November is the last calendar month, and the 16th takes over from December 1.
    savePayChange(
      in: app, expecting: "period|monthly(startDay: 16, payoutMonthOffset: 0)|2026-11-30")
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
  private func openChange(in app: XCUIApplication, screenshot: String? = nil) {
    let proceed = app.buttons["pay-setup.change"]
    XCTAssertTrue(proceed.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    if let screenshot { attachAppStoreScreenshot(app, name: screenshot) }
    for _ in 0..<4 where !proceed.isHittable { scrollUp(in: app.windows.firstMatch) }
    XCTAssertTrue(proceed.isHittable, app.debugDescription)
    proceed.tap()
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

  /// Home, Stats and Schedule show the same month's pay and say what it is, and Profile leads
  /// to that job's pay.
  @MainActor
  func testTheTabsAgreeOnTheMonthsPayAndLeadToPaySettings() {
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

    app.buttons["Schedule"].firstMatch.tap()
    let shiftTime = app.staticTexts.matching(NSPredicate(format: "label == %@", "09:00")).firstMatch
    XCTAssertTrue(shiftTime.waitForExistence(timeout: 30), app.debugDescription)
    XCTAssertTrue(text(containingLabel: "before tax", in: app).exists)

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
  }

  /// Renaming the workplace keeps the drafted times. A drafted event then doesn't decide the
  /// month or date when Add opens from an empty month.
  @MainActor
  func testAnAddDraftSurvivesSettingsAndLeavesTheMonthOnScreen() {
    let app = makeApp(scenario: "app-store-screenshots")
    app.launchArguments += ["-defaultStartupTab", "home", "-shiftsViewMode", "YES"]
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

    // An event draft must not move a new shift out of the month on screen.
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
    addShift.tap()

    let singleMode = app.buttons["add-shift.mode.single"]
    XCTAssertTrue(singleMode.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(singleMode.isSelected, "Add shift must leave the previous event mode")
    XCTAssertTrue(monthTitle.waitForExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertEqual(monthTitle.label, "December, 2025")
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
  func testSignInReachesTheEmailFormAtTheLargestTextSize() {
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
    XCTAssertTrue(createAccount.isHittable && app.frame.contains(createAccount.frame))
    XCTAssertTrue(forgotPassword.isHittable && app.frame.contains(forgotPassword.frame))
    revealEmail.tap()
    XCTAssertTrue(
      app.textFields[AccessibilityID.loginEmailOrPhone].waitForExistence(timeout: defaultTimeout),
      "Opening email sign-in should render the input form"
    )
  }

  /// Cancelling a delete keeps the message, confirming removes it for everyone, and a new
  /// message then shows in the thread.
  @MainActor
  func testChatDeletesAMessageOnlyWhenConfirmedAndSendsANewOne() {
    let app = makeApp(scenario: "friends-chat")
    app.launch()
    let outgoing = staticText(withExactLabel: "Earlier outgoing message", in: app)
    assertExists(
      outgoing, in: app, timeout: defaultTimeout, message: "Expected the outgoing message")
    askToDelete(outgoing, in: app)
    // iPhone confirmation dialogs may drop the Cancel button, so fall back to tapping outside.
    if app.buttons[commonCancelLabel].waitForExistence(timeout: 1) {
      app.buttons[commonCancelLabel].firstMatch.tap()
    } else {
      app.otherElements["PopoverDismissRegion"].firstMatch.tap()
    }
    let question = text(containingLabel: "Delete this message for everyone?", in: app)
    XCTAssertTrue(question.waitForNonExistence(timeout: defaultTimeout), app.debugDescription)
    XCTAssertTrue(outgoing.exists, "Expected the message to remain after cancelling")

    askToDelete(outgoing, in: app)
    app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Delete for everyone"))
      .firstMatch.tap()
    XCTAssertTrue(
      outgoing.waitForNonExistence(timeout: defaultTimeout),
      "Expected the message to be deleted after confirming")

    let composer = waitForComposerInput(in: app, timeout: defaultTimeout)
    composer.tap()
    composer.typeText(sentMessageText)
    tapOnceStill(sendButton(in: app))
    XCTAssertTrue(
      waitForComposerToClear(in: app, timeout: defaultTimeout),
      "Expected composer to clear after submitting message")
    assertExists(
      staticText(withExactLabel: sentMessageText, in: app), in: app, timeout: defaultTimeout,
      message: "Expected the sent message to show in the thread")
  }

  /// Opens the message's menu, picks delete and waits for the question.
  @MainActor
  private func askToDelete(_ message: XCUIElement, in app: XCUIApplication) {
    message.press(forDuration: 1)
    let delete = text(containingLabel: "Delete for everyone", in: app)
    assertExists(
      delete, in: app, timeout: defaultTimeout,
      message: "Expected the message menu to say delete removes it for everyone")
    delete.tap()
    assertExists(
      text(containingLabel: "Delete this message for everyone?", in: app), in: app,
      timeout: defaultTimeout, message: "Expected a delete confirmation")
  }

  /// A friend's 05:00 shift in another zone sits on the viewer's day and clock, moves back to
  /// the recorded ones with Their time, and its details name both.
  @MainActor
  func testAFriendsScheduleShowsTheirShiftOnEitherClock() {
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

  /// Typing can hide the keyboard and bring it back, which moves the composer. A tap in between
  /// lands where the button was.
  @MainActor
  private func tapOnceStill(_ element: XCUIElement) {
    let deadline = Date().addingTimeInterval(defaultTimeout)
    var frame = element.frame
    var stillSince = Date()
    while Date().timeIntervalSince(stillSince) < 1, Date() < deadline {
      RunLoop.current.run(until: Date().addingTimeInterval(0.2))
      if element.frame != frame {
        frame = element.frame
        stillSince = Date()
      }
    }
    element.tap()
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
