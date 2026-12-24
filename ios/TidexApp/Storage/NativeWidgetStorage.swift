// swiftlint:disable explicit_type_interface
// swiftlint:disable:previous blanket_disable_command
import Foundation
import UIKit
import WidgetKit
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "NativeWidgetStorage")

// MARK: - Native Widget Storage

private actor NativeWidgetStorageRefreshCoordinator {
  static let shared = NativeWidgetStorageRefreshCoordinator()

  private struct RefreshWaiter {
    let generation: Int
    let continuation: CheckedContinuation<Void, Never>
  }

  private var activeUserIds: [String: Int] = [:]
  private var needsAnotherPass: Set<String> = []
  private var waiters: [String: [RefreshWaiter]] = [:]
  private var generation = 0

  func schedule(userId: String) {
    startRefreshIfNeeded(for: userId, generation: generation)
  }

  func refreshNow(userId: String) async {
    let refreshGeneration = generation
    await withCheckedContinuation { continuation in
      waiters[userId, default: []].append(
        RefreshWaiter(generation: refreshGeneration, continuation: continuation)
      )
      startRefreshIfNeeded(for: userId, generation: refreshGeneration)
    }
  }

  func invalidateAll() {
    generation += 1
    activeUserIds.removeAll()
    needsAnotherPass.removeAll()

    let staleWaiters = waiters.values.flatMap { waiters in
      waiters.map(\.continuation)
    }
    waiters.removeAll()
    staleWaiters.forEach { $0.resume() }
  }

  func shouldApplyResults(for userId: String, generation: Int) -> Bool {
    self.generation == generation && activeUserIds[userId] == generation
  }

  private func startRefreshIfNeeded(for userId: String, generation: Int) {
    if let activeGeneration = activeUserIds[userId] {
      guard activeGeneration == generation else { return }
      needsAnotherPass.insert(userId)
      return
    }

    activeUserIds[userId] = generation
    Task(priority: .utility) { [userId, generation] in
      await self.runRefreshLoop(for: userId, generation: generation)
    }
  }

  private func runRefreshLoop(for userId: String, generation: Int) async {
    while true {
      guard shouldApplyResults(for: userId, generation: generation) else { break }
      needsAnotherPass.remove(userId)
      await NativeWidgetStorage.performRefresh(for: userId, generation: generation)

      guard
        shouldApplyResults(for: userId, generation: generation),
        needsAnotherPass.contains(userId)
      else { break }
    }

    if activeUserIds[userId] == generation {
      activeUserIds.removeValue(forKey: userId)
    }

    let pendingWaiters = waiters[userId] ?? []
    let matchingWaiters = pendingWaiters.filter { $0.generation == generation }
    let remainingWaiters = pendingWaiters.filter { $0.generation != generation }

    if remainingWaiters.isEmpty {
      waiters.removeValue(forKey: userId)
    } else {
      waiters[userId] = remainingWaiters
    }

    matchingWaiters.forEach { $0.continuation.resume() }
  }
}

/// Writes shift data from SwiftData local storage to App Group UserDefaults
/// for widget consumption. This is the native-side equivalent of the WebView's
/// widget-storage.ts that writes via Capacitor.
///
/// Triggered after:
/// - Successful sync (SyncCoordinator)
/// - Local shift changes (ShiftsRepository)
///
/// It also refreshes the shifts and jobs that Spotlight and Siri find.
enum NativeWidgetStorage {
  /// Default currency symbol if settings don't specify one
  private static let defaultCurrencySymbol = "kr"

  /// Storage window: previous month through 90 days ahead
  private static let futureDaysWindow = 90

  static func storedShift(
    _ shift: ShiftWithComputations, jobs: [Job], fallbackCurrency: String
  ) -> StoredShift {
    let job =
      shift.shift.job_id.flatMap { jobId in jobs.first { $0.id == jobId } }
      ?? jobs.first(where: \.is_default)
    let computed = shift.computed
    let hourlyWage =
      computed.paidHours > 0
      ? computed.basePay / computed.paidHours : computed.originalWagePeriods.first?.baseRate ?? 0
    return StoredShift(
      shiftId: shift.id,
      shiftDate: shift.shiftDate,
      startTime: shift.startTime,
      endTime: shift.endTime,
      hourlyWage: hourlyWage,
      supplementRatePerHour: calculateAverageSupplementRate(periods: computed.wagePeriods),
      totalGrossEstimate: computed.gross,
      currencySymbol: job?.currency ?? fallbackCurrency,
      taxRate: shift.taxEnabled ? shift.effectiveTaxPercentage / 100 : nil
    )
  }

  // MARK: - Public API

  /// Update widget storage with current local shift data
  /// - Parameter userId: User ID to fetch shifts for
  static func updateWidgetStorage(for userId: String) {
    Task(priority: .utility) {
      await NativeWidgetStorageRefreshCoordinator.shared.schedule(userId: userId)
    }
  }

  static func refreshWidgetStorageNow(for userId: String) async {
    await NativeWidgetStorageRefreshCoordinator.shared.refreshNow(userId: userId)
  }

  static func invalidatePendingRefreshes() async {
    await NativeWidgetStorageRefreshCoordinator.shared.invalidateAll()
  }

  private struct RefreshSource {
    let settings: UserSettings?
    let snapshots: [WageSnapshot]
    let recurringPatterns: [RecurringShiftRow]
    let jobs: [Job]
  }

  private static func fetchRefreshSource(
    storeActor: LocalStoreActor, userId: String
  ) async -> RefreshSource {
    let settings = await storeActor.fetchUserSettings(userId: userId)
    let snapshots = await storeActor.fetchSnapshots(userId: userId)
    let recurringPatterns = await storeActor.fetchRecurringShifts(userId: userId)
    let jobs = await storeActor.fetchNonDeletedJobs(userId: userId)
    return RefreshSource(
      settings: settings, snapshots: snapshots, recurringPatterns: recurringPatterns, jobs: jobs)
  }

  private static func computeShifts(
    source: RefreshSource, shifts: [ShiftRow], now: Date, visibleRange: (start: Date, end: Date)
  ) -> [ShiftWithComputations] {
    let yearMonth = now.yearMonth()
    return PayrollEngine.computeShiftsForMonth(
      .init(
        year: yearMonth.year,
        month: yearMonth.month,
        shifts: shifts,
        recurring: source.recurringPatterns,
        snapshots: source.snapshots,
        settings: source.settings,
        visibleRange: visibleRange,
        jobs: source.jobs
      ))
  }

  static func performRefresh(for userId: String, generation: Int) async {
    logger.info("Updating widget storage for user \(userId.prefix(8))...")

    let storeActor = await MainActor.run { LocalStore.shared.storeActor }
    let source = await fetchRefreshSource(storeActor: storeActor, userId: userId)

    guard await canApplyResults(for: userId, generation: generation) else { return }

    let currencySymbol = source.settings?.currency ?? defaultCurrencySymbol
    storeCurrency(currencySymbol)

    let now = Date()
    let (startDate, endDate) = refreshDateRange(now: now)

    let computationWindow = PayrollReadWindow(startDate: startDate, endDate: endDate)
      .expandedForOvertime
    let regularShifts = await storeActor.fetchShifts(
      userId: userId,
      startDate: computationWindow.startDate,
      endDate: computationWindow.endDate
    )
    let allShifts = computeShifts(
      source: source, shifts: regularShifts, now: now, visibleRange: (startDate, endDate))

    if allShifts.isEmpty {
      await clearAfterEmptyRefresh(for: userId, generation: generation, jobs: source.jobs)
      return
    }

    let storedShifts = allShifts.map { shift in
      storedShift(shift, jobs: source.jobs, fallbackCurrency: currencySymbol)
    }

    // Write to App Group UserDefaults
    guard await canApplyResults(for: userId, generation: generation) else { return }
    writeShiftsToAppGroup(storedShifts)

    // Trigger widget reload
    reloadWidgetTimelines()
    await AssistantSpotlight.reindex(userId: userId, shifts: allShifts, jobs: source.jobs, now: now)

    // Re-check in-app Live Activity state after fresh shift data is written.
    await checkLiveActivityState()

    // Schedule shift reminder notifications for upcoming shifts
    // Pass shifts directly to avoid race condition with UserDefaults write
    guard await canApplyResults(for: userId, generation: generation) else { return }
    scheduleReminders(for: userId, shifts: storedShifts)

    logger.info("Widget storage updated with \(storedShifts.count) shifts")

    // Reuse the complete work weeks already loaded for both monthly totals.
    guard await canApplyResults(for: userId, generation: generation) else { return }
    updateMonthlyTotalsStorage(
      source: source,
      currencySymbol: currencySymbol,
      currentMonthShifts: regularShifts,
      previousMonthShifts: regularShifts,
      now: now
    )
  }

  private static func canApplyResults(for userId: String, generation: Int) async -> Bool {
    await NativeWidgetStorageRefreshCoordinator.shared.shouldApplyResults(
      for: userId,
      generation: generation
    )
  }

  private static func checkLiveActivityState() async {
    let delegate = await MainActor.run {
      (UIApplication.shared.delegate as? AppDelegate) ?? AppDelegate.shared
    }
    await delegate?.checkAndStartLiveActivityIfNeeded()
  }

  private static func clearAfterEmptyRefresh(for userId: String, generation: Int, jobs: [Job])
    async
  {
    guard await canApplyResults(for: userId, generation: generation) else { return }

    logger.info("No shifts to store for widget")
    if clearStoredShifts() {
      await ShiftReminderScheduler.shared.cancelAllReminders()
      await SmartNotificationScheduler.shared.cancelAllSmartNotifications()
    }
    await AssistantSpotlight.reindex(userId: userId, shifts: [], jobs: jobs)
    await checkLiveActivityState()

    // Events have reminders of their own, so a user without shifts still gets them.
    guard await canApplyResults(for: userId, generation: generation) else { return }
    await EventReminderScheduler.shared.scheduleAllReminders(for: userId)
  }

  private static func scheduleReminders(for userId: String, shifts: [StoredShift]) {
    Task { @MainActor in
      await ShiftReminderScheduler.shared.scheduleAllReminders(for: userId, shifts: shifts)
      await EventReminderScheduler.shared.scheduleAllReminders(for: userId)
      await SmartNotificationScheduler.shared.scheduleSmartNotifications(for: userId)
    }
  }

  /// Previous month through 90 days ahead.
  private static func refreshDateRange(now: Date) -> (startDate: Date, endDate: Date) {
    let calendar = Calendar.gregorianCurrent

    // First day of previous month - use Calendar.date(byAdding:) for safe month arithmetic
    // This correctly handles January -> December rollover without manual year/month math
    let firstDayOfCurrentMonth =
      calendar.date(from: calendar.dateComponents([.year, .month], from: now)) ?? now
    let firstDayOfPreviousMonth =
      calendar.date(byAdding: .month, value: -1, to: firstDayOfCurrentMonth) ?? now

    // 90 days from now
    let endDate = calendar.date(byAdding: .day, value: futureDaysWindow, to: now) ?? now
    return (firstDayOfPreviousMonth, endDate)
  }

  /// Clears the widget storage and cancels every scheduled reminder, as sign-out needs.
  static func clearWidgetStorage() {
    guard clearStoredShifts() else { return }

    Task {
      await ShiftReminderScheduler.shared.cancelAllReminders()
      await EventReminderScheduler.shared.cancelAllReminders()
      await SmartNotificationScheduler.shared.cancelAllSmartNotifications()
    }
  }

  /// Removes the shifts and totals the widgets show. Returns false without the App Group.
  private static func clearStoredShifts() -> Bool {
    guard let userDefaults = sharedUserDefaults() else {
      logger.warning("Unable to access App Group UserDefaults")
      return false
    }

    userDefaults.removeObject(forKey: WidgetAppGroup.shiftsKey)
    userDefaults.removeObject(forKey: WidgetAppGroup.monthlyTotalsKey)
    reloadWidgetTimelines()
    logger.info("Widget storage cleared")
    return true
  }

  // MARK: - Private Helpers

  private static func sharedUserDefaults() -> UserDefaults? {
    guard let userDefaults = WidgetAppGroup.sharedUserDefaults() else {
      logger.error("App Group container not available: \(WidgetAppGroup.id)")
      return nil
    }
    return userDefaults
  }

  private static func writeShiftsToAppGroup(_ shifts: [StoredShift]) {
    guard let userDefaults = sharedUserDefaults() else {
      logger.warning("Unable to access App Group UserDefaults")
      return
    }

    do {
      let encoder = JSONEncoder()
      let data = try encoder.encode(shifts)
      let jsonString = String(data: data, encoding: .utf8)
      userDefaults.set(jsonString, forKey: WidgetAppGroup.shiftsKey)
      logger.debug("Wrote \(shifts.count) shifts to App Group")
    } catch {
      logger.error("Failed to encode shifts for widget: \(error.localizedDescription)")
    }
  }

  private static func storeCurrency(_ currency: String) {
    guard let userDefaults = sharedUserDefaults() else {
      logger.warning("Unable to access App Group UserDefaults for currency")
      return
    }
    userDefaults.set(currency, forKey: WidgetAppGroup.currencyKey)
    logger.debug("Stored user currency: \(currency)")
  }

  private static func reloadWidgetTimelines() {
    WidgetCenter.shared.reloadAllTimelines()
    logger.debug("Widget timelines reloaded")
  }

  /// Calculate weighted average supplement rate from wage periods
  /// - Parameter periods: Array of wage periods
  /// - Returns: Weighted average supplement rate
  private static func calculateAverageSupplementRate(periods: [WagePeriod]) -> Double {
    guard !periods.isEmpty else { return 0 }

    var totalWeightedSupplement: Double = 0
    var totalMinutes: Double = 0

    for period in periods {
      totalWeightedSupplement += period.supplementRate * period.durationMinutes
      totalMinutes += period.durationMinutes
    }

    return totalMinutes > 0 ? totalWeightedSupplement / totalMinutes : 0
  }
}

// MARK: - Monthly totals and friend widget storage

extension NativeWidgetStorage {
  // MARK: - Monthly Totals Storage (TotalCard Widget)

  // Update widget storage with current month totals for the TotalCard widget.
  // Called automatically from updateWidgetStorage.
  private static func updateMonthlyTotalsStorage(
    source: RefreshSource,
    currencySymbol: String,
    currentMonthShifts: [ShiftRow],
    previousMonthShifts: [ShiftRow],
    now: Date
  ) {
    let calendar = Calendar.gregorianCurrent

    // Get current month
    let currentYear = calendar.component(.year, from: now)
    let currentMonth = calendar.component(.month, from: now)

    // Calculate previous month date range
    let previousYM = Date.previousYearMonth(from: (year: currentYear, month: currentMonth))

    // Compute shifts with payroll using PayrollEngine
    let computedCurrentShifts = PayrollEngine.computeShiftsForMonth(
      .init(
        year: currentYear,
        month: currentMonth,
        shifts: currentMonthShifts,
        recurring: source.recurringPatterns,
        snapshots: source.snapshots,
        settings: source.settings,
        jobs: source.jobs
      )
    )

    let computedPreviousShifts = PayrollEngine.computeShiftsForMonth(
      .init(
        year: previousYM.year,
        month: previousYM.month,
        shifts: previousMonthShifts,
        recurring: source.recurringPatterns,
        snapshots: source.snapshots,
        settings: source.settings,
        jobs: source.jobs
      )
    )

    // Get half-tax month from settings
    let halfTaxMonth = source.settings?.half_tax_month

    // Calculate totals using PayrollEngine (handles half-tax and conflict exclusion)
    let currentTotals = PayrollEngine.summarizeShiftTotals(
      shifts: computedCurrentShifts,
      halfTaxMonth: halfTaxMonth,
      earningsMonth: currentMonth,
      now: now
    )

    let previousTotals = PayrollEngine.summarizeShiftTotals(
      shifts: computedPreviousShifts,
      halfTaxMonth: halfTaxMonth,
      earningsMonth: previousYM.month,
      now: now
    )

    // Determine if tax is enabled (from first shift or default to false)
    let taxEnabled = computedCurrentShifts.first?.taxEnabled ?? false

    // Count remaining (not-yet-completed) shifts.
    // Using end-time logic ensures same-day upcoming shifts are not counted as done.
    let plannedCount = computedCurrentShifts.filter { shift in
      !Date.hasShiftEnded(
        shiftDate: shift.shiftDate,
        startTime: shift.startTime,
        endTime: shift.endTime,
        referenceDate: now
      )
    }.count

    // Calculate total hours worked this month
    let totalHours = computedCurrentShifts.map(\.paidHours).reduce(0.0, +)

    // Calculate percentage change vs previous month
    let percentageChange: Double? =
      previousTotals.gross > 0
      ? ((currentTotals.gross - previousTotals.gross) / previousTotals.gross) * 100
      : nil

    // Build StoredMonthlyTotals
    let monthlyTotals = StoredMonthlyTotals(
      gross: currentTotals.gross,
      net: taxEnabled ? currentTotals.net : nil,
      completedGross: currentTotals.completedGross,
      completedNet: taxEnabled ? currentTotals.completedNet : nil,
      shiftCount: computedCurrentShifts.count,
      plannedCount: plannedCount,
      totalHours: totalHours,
      percentageChange: percentageChange,
      yearMonth: String(format: "%04d-%02d", currentYear, currentMonth),
      taxEnabled: taxEnabled,
      currencySymbol: currencySymbol,
      updatedAt: now
    )

    // Write to App Group
    writeMonthlyTotalsToAppGroup(monthlyTotals)

    logger.info(
      "Monthly totals updated: gross=\(currentTotals.gross), shifts=\(computedCurrentShifts.count)")
  }

  /// Write monthly totals to App Group UserDefaults
  private static func writeMonthlyTotalsToAppGroup(_ totals: StoredMonthlyTotals) {
    guard let userDefaults = sharedUserDefaults() else {
      logger.warning("Unable to access App Group UserDefaults for monthly totals")
      return
    }

    do {
      let encoder = JSONEncoder()
      encoder.dateEncodingStrategy = .iso8601
      let data = try encoder.encode(totals)
      let jsonString = String(data: data, encoding: .utf8)
      userDefaults.set(jsonString, forKey: WidgetAppGroup.monthlyTotalsKey)
      logger.debug("Wrote monthly totals to App Group")
    } catch {
      logger.error("Failed to encode monthly totals for widget: \(error.localizedDescription)")
    }
  }

  // MARK: - Friend Widget Storage

  /// Update widget storage with friend/sharer data for the Friend's Shift widget
  /// - Parameters:
  ///   - sharers: List of users who share their shifts with the current user
  ///   - previews: Shift previews for each sharer
  @MainActor
  static func updateFriendWidgetStorage(
    sharers: [SharedUser],
    previews: [SharerShiftPreview]
  ) {
    logger.info(
      "Updating friend widget storage with \(sharers.count) sharers and \(previews.count) previews")

    guard let userDefaults = sharedUserDefaults() else {
      logger.warning("Unable to access App Group UserDefaults for friend widget storage")
      return
    }

    // Get currency
    let currencySymbol =
      userDefaults.string(forKey: WidgetAppGroup.currencyKey) ?? defaultCurrencySymbol

    // Convert sharers to WidgetSharer format
    let widgetSharers = sharers.map { $0.toWidgetSharer() }

    // Convert previews to StoredFriendShift format
    let storedShifts = previews.compactMap { preview in
      StoredFriendShift.from(
        preview: preview,
        currencySymbol: currencySymbol
      )
    }

    // Write to App Group UserDefaults
    writeFriendSharersToAppGroup(widgetSharers, userDefaults: userDefaults)
    writeFriendShiftsToAppGroup(storedShifts, userDefaults: userDefaults)

    // Reload widget timelines
    reloadWidgetTimelines()

    let avatarURLs = Dictionary(
      sharers.compactMap { sharer in
        sharer.avatarUrl.flatMap(URL.init(string:)).map { (sharer.id, $0) }
      },
      uniquingKeysWith: { first, _ in first }
    )
    Task.detached(priority: .utility) {
      await cacheFriendAvatars(avatarURLs)
    }

    logger.info(
      "Friend widget storage updated with \(widgetSharers.count) sharers and \(storedShifts.count) shifts"
    )
  }

  /// Clear friend widget storage (e.g., on logout)
  static func clearFriendWidgetStorage() {
    guard let userDefaults = sharedUserDefaults() else {
      logger.warning("Unable to access App Group UserDefaults")
      return
    }

    userDefaults.removeObject(forKey: WidgetAppGroup.friendSharersKey)
    userDefaults.removeObject(forKey: WidgetAppGroup.friendShiftsKey)
    if let directory = friendAvatarsDirectory() {
      try? FileManager.default.removeItem(at: directory)
    }
    reloadWidgetTimelines()

    logger.info("Friend widget storage cleared")
  }

  /// Widgets can't fetch remote images, so the app saves small avatar files
  /// named `<sharer id>.jpg` in the App Group for the Friends widget to read.
  private static func cacheFriendAvatars(_ urls: [String: URL]) async {
    guard let directory = friendAvatarsDirectory() else { return }
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

    let existing = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    for file in existing where urls[(file as NSString).deletingPathExtension] == nil {
      try? FileManager.default.removeItem(at: directory.appendingPathComponent(file))
    }

    var changed = false
    for (id, url) in urls {
      guard let (data, _) = try? await URLSession.shared.data(from: url),
        let image = UIImage(data: data),
        let thumbnail = await image.byPreparingThumbnail(ofSize: CGSize(width: 120, height: 120)),
        let jpeg = thumbnail.jpegData(compressionQuality: 0.85)
      else { continue }
      let fileURL = directory.appendingPathComponent("\(id).jpg")
      if (try? Data(contentsOf: fileURL)) != jpeg {
        try? jpeg.write(to: fileURL, options: .atomic)
        changed = true
      }
    }
    if changed {
      await MainActor.run { reloadWidgetTimelines() }
    }
  }

  private static func friendAvatarsDirectory() -> URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: WidgetAppGroup.id)?
      .appendingPathComponent("friend-avatars", isDirectory: true)
  }

  private static func writeFriendSharersToAppGroup(
    _ sharers: [WidgetSharer], userDefaults: UserDefaults
  ) {
    do {
      let encoder = JSONEncoder()
      let data = try encoder.encode(sharers)
      let jsonString = String(data: data, encoding: .utf8)
      userDefaults.set(jsonString, forKey: WidgetAppGroup.friendSharersKey)
      logger.debug("Wrote \(sharers.count) friend sharers to App Group")
    } catch {
      logger.error("Failed to encode friend sharers for widget: \(error.localizedDescription)")
    }
  }

  private static func writeFriendShiftsToAppGroup(
    _ shifts: [StoredFriendShift], userDefaults: UserDefaults
  ) {
    do {
      let encoder = JSONEncoder()
      let data = try encoder.encode(shifts)
      let jsonString = String(data: data, encoding: .utf8)
      userDefaults.set(jsonString, forKey: WidgetAppGroup.friendShiftsKey)
      logger.debug("Wrote \(shifts.count) friend shifts to App Group")
    } catch {
      logger.error("Failed to encode friend shifts for widget: \(error.localizedDescription)")
    }
  }
}
