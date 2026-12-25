// swiftlint:disable:next blanket_disable_command
// swiftlint:disable anonymous_argument_in_multiline_closure conditional_returns_on_newline cyclomatic_complexity
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable discouraged_optional_collection explicit_acl explicit_top_level_acl explicit_type_interface
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_length function_body_length line_length multiline_arguments_brackets
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_empty_block no_grouping_extension no_magic_numbers pattern_matching_keywords
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable prefixed_toplevel_constant required_deinit
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable type_body_length
import ActivityKit
import UIKit
import os

private let launchLog = Logger(subsystem: "no.tidex.app", category: "Launch")

class AppDelegate: UIResponder, UIApplicationDelegate {
  /// Stable reference for flows where `UIApplication.shared.delegate` is wrapped by runtime internals.
  static weak var shared: AppDelegate?

  // Track background task to ensure proper cleanup
  // This prevents "Background task still not ended after expiration handlers were called" warning
  private var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid
  private var backgroundCleanupTask: Task<Void, Never>?

  // App Group identifier for shared storage
  private let appGroupId = "group.no.tidex.app"

  private let apnsTokenDefaultsKey = "apns_device_token"

  /// Prevents duplicate APNs registration calls while one is in flight
  private var apnsRegistrationInFlight = false
  /// Collapses rapid foreground/sync/auth triggers into one serialized maintenance run.
  private var liveActivityMaintenanceTask: Task<Void, Never>?
  private var liveActivityMaintenancePending = false
  private var liveActivityRequestGeneration = 0

  override init() {
    super.init()
    Self.shared = self
  }

  private func minutes(from time: String) -> Int? {
    let parts = time.split(separator: ":").compactMap { Int($0) }
    guard parts.count >= 2 else { return nil }
    return parts[0] * 60 + parts[1]
  }

  private func isCrossMidnight(startTime: String, endTime: String) -> Bool {
    guard let startMinutes = minutes(from: startTime),
      let endMinutes = minutes(from: endTime)
    else {
      return endTime <= startTime
    }
    return endMinutes <= startMinutes
  }

  private func isTemporaryClockActivity(_ attributes: ShiftActivityAttributes) -> Bool {
    if let explicitFlag = attributes.isTemporaryClock {
      return explicitFlag
    }

    // Legacy fallback for activities created before the explicit marker existed.
    return attributes.endTime == "00:00"
      && attributes.totalGrossEstimate == 0
      && attributes.hourlyWage == 0
      && attributes.supplementRatePerHour == 0
  }

  private func doublesMatch(_ lhs: Double, _ rhs: Double, tolerance: Double = 0.01) -> Bool {
    abs(lhs - rhs) <= tolerance
  }

  private func optionalDoublesMatch(_ lhs: Double?, _ rhs: Double?, tolerance: Double = 0.01)
    -> Bool
  {
    switch (lhs, rhs) {
    case (nil, nil):
      return true

    case (let lhsValue?, let rhsValue?):
      return doublesMatch(lhsValue, rhsValue, tolerance: tolerance)

    default:
      return false
    }
  }

  private func hasTemporaryClockSession(shiftId: String) -> Bool {
    let defaults = UserDefaults.standard
    let sessionKeyPrefix = "dashboard.clock.temporary-session."

    for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(sessionKeyPrefix) {
      guard
        let data = defaults.data(forKey: key),
        let session = try? JSONDecoder().decode(TemporaryClockSession.self, from: data)
      else {
        continue
      }

      if session.id == shiftId {
        return true
      }
    }

    return false
  }

  private func isTerminalLiveActivityState(_ state: ActivityState) -> Bool {
    switch state {
    case .ended, .dismissed:
      return true

    default:
      return false
    }
  }

  private func nonTerminalLiveActivities() -> [Activity<ShiftActivityAttributes>] {
    Activity<ShiftActivityAttributes>.activities.filter {
      !isTerminalLiveActivityState($0.activityState)
    }
  }

  /// ActivityKit reports terminal state even when the ended activity remains in `activities`.
  /// Bound the wait so an unresponsive system service cannot hold maintenance open.
  @MainActor
  private func waitForLiveActivityToEnd(id: String) async {
    guard let activity = Activity<ShiftActivityAttributes>.activities.first(where: { $0.id == id }),
      !isTerminalLiveActivityState(activity.activityState)
    else { return }
    // ActivityKit marks the iterator Sendable, but not the activity or sequence.
    let updates = activity.activityStateUpdates.makeAsyncIterator()
    await withTaskGroup(of: Void.self) { group in
      group.addTask {
        while let state = await updates.next() {
          if state == .ended || state == .dismissed { return }
        }
      }
      group.addTask {
        try? await Task.sleep(for: .seconds(2))
      }
      await group.next()
      group.cancelAll()
    }
  }

  private func sharedUserDefaults() -> UserDefaults? {
    guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupId) != nil
    else {
      return nil
    }
    return UserDefaults(suiteName: appGroupId)
  }

  private func loadStoredShiftsFromSharedDefaults() async -> [StoredShift] {
    await withCheckedContinuation { continuation in
      DispatchQueue.global(qos: .userInitiated).async { [appGroupId] in
        guard
          FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupId)
            != nil,
          let userDefaults = UserDefaults(suiteName: appGroupId),
          let shiftsJson = userDefaults.string(forKey: "upcoming_shifts"),
          let shiftsData = shiftsJson.data(using: .utf8),
          let shifts = try? JSONDecoder().decode([StoredShift].self, from: shiftsData)
        else {
          continuation.resume(returning: [])
          return
        }

        continuation.resume(returning: shifts)
      }
    }
  }

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    launchLog.info("[Launch] AppDelegate.didFinishLaunching START")

    // --- Synchronous (must complete before launch finishes) ---

    // Before anything reads Clerk.shared. Restores the stored session synchronously.
    ClerkSetup.configure()

    // Must be set before any notifications arrive
    UNUserNotificationCenter.current().delegate = self
    NotificationService.shared.registerNotificationCategories()
    LiveActivityPushTokenService.shared.startObserving()

    // Prewarm the cached theme before SwiftUI builds the first frame.
    _ = AppearanceManager.shared

    // Prewarm coordinator so auth listener starts before RootContent is created.
    _ = AppCoordinator.shared
    ConnectivityMonitor.shared.start()

    // Trivial async system call
    application.registerForRemoteNotifications()

    // --- Deferred (fire-and-forget, never blocks launch or first frame) ---

    Task { @MainActor in
      ImageCache.shared.clearExpired()
    }

    launchLog.info("[Launch] AppDelegate.didFinishLaunching END")
    return true
  }

  // WARNING: Do NOT override configurationForConnecting to set a custom UIWindowSceneDelegate.
  // In a SwiftUI @main App lifecycle, SwiftUI manages window creation via its own internal
  // scene delegate. Setting a custom delegateClass replaces it, and if that delegate doesn't
  // fully manage the window, SwiftUI's fallback is unreliable — causing a permanent black
  // screen on launch.

  /// Check if there's an ongoing shift and start a Live Activity if needed.
  /// Also ends any Live Activities for shifts that are no longer ongoing.
  /// This is called from:
  /// - App foreground (when user opens the app)
  /// - App launch (in didFinishLaunchingWithOptions)
  /// - After widget storage update (when shifts are synced/edited)
  ///
  /// This ensures the Live Activity starts whenever the app is active and data is refreshed.
  func checkAndStartLiveActivityIfNeeded() async {
    if let task = liveActivityMaintenanceTask {
      liveActivityMaintenancePending = true
      await task.value
      return
    }

    let task = Task { @MainActor [weak self] in
      guard let self else { return }
      repeat {
        liveActivityMaintenancePending = false
        await performLiveActivityMaintenance()
      } while liveActivityMaintenancePending && !Task.isCancelled
      liveActivityMaintenanceTask = nil
    }
    liveActivityMaintenanceTask = task
    await task.value
  }

  @MainActor
  private func performLiveActivityMaintenance() async {
    guard !Task.isCancelled else { return }
    // Check if Live Activities are enabled
    let authInfo = ActivityAuthorizationInfo()
    guard authInfo.areActivitiesEnabled else {
      return
    }

    // First, end any Live Activities for shifts that are no longer ongoing
    _ = await endStaleActivities()

    // Check if there's already an active activity
    let remainingActivities = Activity<ShiftActivityAttributes>.activities.filter {
      !isTerminalLiveActivityState($0.activityState)
    }
    guard remainingActivities.isEmpty else {
      return
    }

    // Read upcoming shifts from shared storage
    let shifts = await loadStoredShiftsFromSharedDefaults()
    guard !Task.isCancelled, !shifts.isEmpty else {
      return
    }

    // Parse shifts and find ongoing one
    let now = Date()

    // Find the ongoing shift without verbose per-shift logging
    if let ongoingShift = shifts.first(where: { isShiftOngoing($0, at: now) }) {
      await startLiveActivityForShift(ongoingShift)
    }
    // Silent when no ongoing shift - this is the normal case
  }

  /// End any Live Activities whose shifts are no longer ongoing.
  /// This handles cases where:
  /// - A shift was edited to change its time so it's no longer current
  /// - A shift was deleted
  /// - The shift has ended naturally
  @MainActor
  private func endStaleActivities() async -> Bool {
    let activities = Activity<ShiftActivityAttributes>.activities.filter {
      !isTerminalLiveActivityState($0.activityState)
    }
    guard !activities.isEmpty else { return false }

    // Read current shifts from storage
    let currentShifts = await loadStoredShiftsFromSharedDefaults()

    let now = Date()
    var endedAny = false

    for activity in activities {
      let shiftId = activity.attributes.shiftId

      // Find the shift in current storage
      let matchingShift = currentShifts.first { $0.shiftId == shiftId }

      var shouldEnd = false
      if matchingShift == nil {
        if isTemporaryClockActivity(activity.attributes) {
          if hasTemporaryClockSession(shiftId: shiftId) {
            // Temporary clock sessions are local-only and not part of upcoming_shifts.
            // Keep the activity alive until explicit cancel/commit/handoff logic ends it.
            continue
          }
          // Temporary activity has no backing local session anymore (e.g., after sign-out/reset).
          shouldEnd = true
        } else {
          // Shift was deleted
          shouldEnd = true
        }
      } else if let shift = matchingShift {
        // Shift exists - check if it's still ongoing
        if !isShiftOngoing(shift, at: now) {
          shouldEnd = true
        } else if shouldReplaceActivity(activity, with: shift) {
          shouldEnd = true
        }
      }

      if shouldEnd {
        endedAny = true
        await Activity<ShiftActivityAttributes>.endImmediately(id: activity.id)
        await waitForLiveActivityToEnd(id: activity.id)
      }
    }

    return endedAny
  }

  /// Immediately end any active Live Activity for the specified shift.
  /// Used when a shift is manually ended from the UI.
  func endLiveActivity(for shiftId: String) {
    Task { @MainActor [weak self] in
      let matchingActivities = Activity<ShiftActivityAttributes>.activities.filter {
        $0.attributes.shiftId == shiftId
      }
      guard !matchingActivities.isEmpty else { return }

      for activity in matchingActivities {
        await Activity<ShiftActivityAttributes>.endImmediately(id: activity.id)
        await self?.waitForLiveActivityToEnd(id: activity.id)
      }

      // Re-check immediately so replacement activities can start without waiting
      // for another foreground/sync trigger.
      await self?.checkAndStartLiveActivityIfNeeded()
    }
  }

  @MainActor
  func endAllLiveActivities(reason _: String = "user context changed") async {
    liveActivityRequestGeneration += 1
    liveActivityMaintenancePending = false
    liveActivityMaintenanceTask?.cancel()
    let activities = Activity<ShiftActivityAttributes>.activities
    guard !activities.isEmpty else { return }

    for activity in activities {
      let id = activity.id
      await activity.end(nil, dismissalPolicy: .immediate)
      await waitForLiveActivityToEnd(id: id)
    }

    liveActivityMaintenancePending = false
  }

  /// Start a temporary open-ended clock Live Activity.
  /// Uses `startDate` as both start and timer anchor so the Live Activity timer counts up.
  @MainActor
  func startTemporaryLiveActivity(
    shiftId: String,
    startedAt: Date,
    currencySymbol: String? = "kr"
  ) async {
    let authInfo = ActivityAuthorizationInfo()
    guard authInfo.areActivitiesEnabled else {
      return
    }

    // Ensure stale/previous activities do not block starting a fresh temporary clock activity.
    await endAllLiveActivities(reason: "starting temporary clock activity")
    guard nonTerminalLiveActivities().isEmpty else {
      return
    }

    let isoDate = FormatterCache.isoDateFormatter(timeZone: Date.localTimeZone).string(
      from: startedAt)
    let timeFormatter = DateFormatter()
    timeFormatter.calendar = Calendar(identifier: .gregorian)
    timeFormatter.locale = Locale(identifier: "en_US_POSIX")
    timeFormatter.timeZone = Date.localTimeZone
    timeFormatter.dateFormat = "HH:mm"
    let startTime = timeFormatter.string(from: startedAt)

    let attributes = ShiftActivityAttributes(
      shiftId: shiftId,
      shiftDate: isoDate,
      startTime: startTime,
      endTime: "00:00",
      hourlyWage: 0,
      supplementRatePerHour: 0,
      totalGrossEstimate: 0,
      startDate: startedAt,
      endDate: startedAt,
      totalNetEstimate: nil,
      currencySymbol: currencySymbol ?? "kr",
      isTemporaryClock: true
    )

    let initialState = ShiftActivityAttributes.ContentState(
      currentEarnings: 0,
      remainingMinutes: 0,
      progressPercent: 0
    )

    _ = await requestLiveActivity(
      attributes: attributes, content: .init(state: initialState, staleDate: nil), pushType: nil)
  }

  private func isShiftOngoing(_ shift: StoredShift, at date: Date) -> Bool {
    guard let range = shiftDateRange(for: shift) else { return false }
    return date >= range.startDate && date < range.endDate
  }

  private func shiftDateRange(for shift: StoredShift) -> (startDate: Date, endDate: Date)? {
    guard let startDate = FormatterCache.shiftDateTime(date: shift.shiftDate, time: shift.startTime)
    else {
      return nil
    }

    var endDate =
      FormatterCache.shiftDateTime(date: shift.shiftDate, time: shift.endTime) ?? startDate
    if isCrossMidnight(startTime: shift.startTime, endTime: shift.endTime) {
      endDate = Calendar.gregorianCurrent.date(byAdding: .day, value: 1, to: endDate) ?? endDate
    }

    return (startDate: startDate, endDate: endDate)
  }

  private func shiftTotalNetEstimate(_ shift: StoredShift) -> Double? {
    shift.taxRate.map { taxRate in
      shift.totalGrossEstimate * (1.0 - taxRate)
    }
  }

  private func shouldReplaceActivity(
    _ activity: Activity<ShiftActivityAttributes>,
    with shift: StoredShift
  ) -> Bool {
    guard let range = shiftDateRange(for: shift) else { return false }

    let attributes = activity.attributes
    let expectedNetEstimate = shiftTotalNetEstimate(shift)
    let expectedCurrency = shift.currencySymbol ?? "kr"
    let currentCurrency = attributes.currencySymbol ?? "kr"

    return attributes.shiftDate != shift.shiftDate
      || attributes.startTime != shift.startTime
      || attributes.endTime != ShiftCardFormatter.closingTime(shift.endTime)
      || !doublesMatch(attributes.hourlyWage, shift.hourlyWage)
      || !doublesMatch(attributes.supplementRatePerHour, shift.supplementRatePerHour)
      || !doublesMatch(attributes.totalGrossEstimate, shift.totalGrossEstimate)
      || !optionalDoublesMatch(attributes.totalNetEstimate, expectedNetEstimate)
      || currentCurrency != expectedCurrency
      || abs(attributes.startDate.timeIntervalSince(range.startDate)) > 1
      || abs(attributes.endDate.timeIntervalSince(range.endDate)) > 1
  }

  private func startLiveActivityForShift(_ shift: StoredShift) async {
    let now = Date()
    guard let range = shiftDateRange(for: shift) else {
      return
    }

    let startDate = range.startDate
    let endDate = range.endDate

    let elapsed = now.timeIntervalSince(startDate)
    let total = endDate.timeIntervalSince(startDate)
    let progress = min(100, max(0, (elapsed / total) * 100))
    let hoursWorked = elapsed / 3_600
    let totalRate = shift.hourlyWage + shift.supplementRatePerHour
    let earnings = hoursWorked * totalRate
    let remainingMinutes = max(0, Int((total - elapsed) / 60))

    // Calculate net amount if tax rate is configured
    let totalNetEstimate = shiftTotalNetEstimate(shift)

    // Include startDate and endDate for real-time SwiftUI timer updates
    let attributes = ShiftActivityAttributes(
      shiftId: shift.shiftId,
      shiftDate: shift.shiftDate,
      startTime: shift.startTime,
      endTime: ShiftCardFormatter.closingTime(shift.endTime),
      hourlyWage: shift.hourlyWage,
      supplementRatePerHour: shift.supplementRatePerHour,
      totalGrossEstimate: shift.totalGrossEstimate,
      startDate: startDate,
      endDate: endDate,
      totalNetEstimate: totalNetEstimate,
      currencySymbol: shift.currencySymbol ?? "kr",
      isTemporaryClock: false
    )

    // Initial state values are now fallback - the UI calculates real-time values
    let initialState = ShiftActivityAttributes.ContentState(
      currentEarnings: earnings,
      remainingMinutes: remainingMinutes,
      progressPercent: progress
    )

    if let activity = await requestLiveActivity(
      attributes: attributes, content: .init(state: initialState, staleDate: endDate),
      pushType: .token
    ) {
      LiveActivityPushTokenService.shared.observe(activity, locallyStarted: true)
    }
  }

  private func requestLiveActivity(
    attributes: ShiftActivityAttributes,
    content: ActivityContent<ShiftActivityAttributes.ContentState>,
    pushType: PushType?
  ) async -> Activity<ShiftActivityAttributes>? {
    let generation = liveActivityRequestGeneration
    let maxAttempts = 3
    for attempt in 1...maxAttempts {
      guard !Task.isCancelled, generation == liveActivityRequestGeneration else { return nil }
      do {
        let activity = try Activity.request(
          attributes: attributes, content: content, pushType: pushType)
        return activity
      } catch {
        guard attempt < maxAttempts else {
          launchLog.error(
            "Failed to start Live Activity: \(error.localizedDescription, privacy: .private)")
          return nil
        }
        // ActivityKit can briefly reject a replacement just after the previous activity ends.
        do { try await Task.sleep(for: .milliseconds(300)) } catch { return nil }
      }
    }
    return nil
  }

  func applicationWillTerminate(_: UIApplication) {
    // Called when the application is about to terminate. Save data if appropriate.
    endBackgroundTaskIfNeeded()
  }

  // MARK: - Background Task Management

  /// Starts a background task with a proper expiration handler
  /// This gives background operations time to finish
  func startBackgroundTask() {
    // End any existing task first
    endBackgroundTaskIfNeeded()

    backgroundTaskID = UIApplication.shared.beginBackgroundTask(withName: "TidexCleanup") {
      [weak self] in
      // Expiration handler - called when iOS is about to terminate the task
      // We MUST end the task here to avoid the warning
      self?.endBackgroundTaskIfNeeded()
    }

    // Give a moment to flush pending operations, then end the task
    // This prevents the task from running indefinitely
    backgroundCleanupTask = Task { @MainActor [weak self] in
      do { try await Task.sleep(for: .seconds(2)) } catch { return }
      self?.endBackgroundTaskIfNeeded()
    }
  }

  /// Ends any active background task to prevent iOS termination warning
  func endBackgroundTaskIfNeeded() {
    backgroundCleanupTask?.cancel()
    backgroundCleanupTask = nil
    if backgroundTaskID != .invalid {
      UIApplication.shared.endBackgroundTask(backgroundTaskID)
      backgroundTaskID = .invalid
    }
  }

  // MARK: - Remote Notification Registration
  func application(
    _: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    // Convert token to hex string for storage
    let tokenString = deviceToken.map { String(format: "%02.2hhx", $0) }.joined()

    cacheAPNsToken(tokenString)

    Task { @MainActor in
      await registerAPNsToken(tokenString)
    }
  }

  func application(
    _: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error
  ) {
    launchLog.error("[APNs] Failed to register: \(error.localizedDescription, privacy: .private)")
    Task { @MainActor in
      PushNotificationManager.shared.apnsRegistrationFailed(error)
    }
  }

  func application(
    _: UIApplication,
    didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    let deliveryMode = userInfo["delivery_mode"] as? String
    if deliveryMode == "withdraw" {
      // The message was deleted, so its notification leaves the lock screen.
      let messageId = userInfo["message_id"] as? String ?? ""
      Task { @MainActor in
        await NotificationService.shared.clearDeliveredFriendChatNotification(
          forMessageId: messageId)
        completionHandler(.newData)
      }
      return
    }
    guard deliveryMode == "prefetch" else {
      completionHandler(.noData)
      return
    }

    let threadId = userInfo["thread_id"] as? String
    let messageId = userInfo["message_id"] as? String
    launchLog.info(
      "Received silent prefetch push thread=\(threadId ?? "<missing>", privacy: .private) message=\(messageId ?? "<missing>", privacy: .private)"
    )

    Task { @MainActor in
      let outcome = await FriendNotificationMessagePrefetcher.shared.prefetchBackgroundMessage(
        threadId: threadId,
        messageId: messageId
      )
      launchLog.info(
        "Silent prefetch completion result=\(String(describing: outcome.backgroundFetchResult.rawValue), privacy: .public)"
      )
      completionHandler(outcome.backgroundFetchResult)
    }
  }

  /// Register APNs token with Convex as the signed-in user.
  private func registerAPNsToken(_ token: String) async {
    // Prevent duplicate in-flight registrations
    guard !apnsRegistrationInFlight else { return }

    apnsRegistrationInFlight = true
    defer { apnsRegistrationInFlight = false }

    do {
      struct PushDeviceResponse: Decodable {
        let success: Bool
      }

      struct PushDeviceArgs: Encodable, Sendable {
        let apnsToken: String
        let platform = "ios"
        let deviceId: String?
        let deviceModel: String
        let appVersion: String?
        enum CodingKeys: String, CodingKey {
          case apnsToken = "apns_token"
          case platform
          case deviceId = "device_id"
          case deviceModel = "device_model"
          case appVersion = "app_version"
        }
      }

      // Push tokens are user-scoped server records. If APNs returns a token
      // while the app is signed out, keep the cached token and retry after login.
      guard let session = await AuthSessionManager.shared.getSessionIfAvailable(),
        !session.user.isImpersonating
      else {
        launchLog.debug("[APNs] Skipping registration without a normal authenticated session")
        return
      }

      // Use identifierForVendor as device ID for token rotation detection
      let (deviceModel, deviceId) = await MainActor.run {
        let device = UIDevice.current
        return (device.model, device.identifierForVendor?.uuidString)
      }
      let payload = PushDeviceArgs(
        apnsToken: token,
        deviceId: deviceId,
        deviceModel: deviceModel,
        appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
      )

      let response: PushDeviceResponse = try await ConvexAPI.app.mutation(
        "devices:registerPush", payload)

      if response.success {
        // The server's row for this phone now belongs to this session.
        PendingDeviceUnregistration.clear()
        await MainActor.run {
          PushNotificationManager.shared.registrationSucceeded()
        }
        // The Live Activity endpoint requires the push-device row created above.
        await LiveActivityPushTokenService.shared.registerCachedTokensIfNeeded()
      } else {
        launchLog.error("[APNs] Registration did not succeed")
        await MainActor.run {
          PushNotificationManager.shared.serverRegistrationFailed(
            "Registration failed", underlying: nil)
        }
      }
    } catch let error where isAPNsRegistrationCancellation(error) {
      launchLog.debug("[APNs] Token registration cancelled")
    } catch {
      launchLog.error(
        "[APNs] Failed to register token: \(error.localizedDescription, privacy: .private)")
      await MainActor.run {
        PushNotificationManager.shared.serverRegistrationFailed(
          error.localizedDescription,
          underlying: error
        )
      }
    }
  }

  private func isAPNsRegistrationCancellation(_ error: Error) -> Bool {
    if error is CancellationError {
      return true
    }

    let nsError = error as NSError
    return nsError.domain == NSURLErrorDomain
      && nsError.code == URLError.Code.cancelled.rawValue
  }

  private func cacheAPNsToken(_ token: String) {
    UserDefaults.standard.set(token, forKey: apnsTokenDefaultsKey)
  }

  private func cachedAPNsToken() -> String? {
    UserDefaults.standard.string(forKey: apnsTokenDefaultsKey)
  }

  func registerCachedAPNsTokenIfNeeded() async {
    if let token = cachedAPNsToken() {
      await registerAPNsToken(token)
    }
  }

  /// Removes this device's push registration for the signed-in user. Call before
  /// sign-out while the session is still valid. The token stays cached so the next
  /// user can register it after login.
  func unregisterCachedAPNsToken() async {
    guard let token = cachedAPNsToken() else { return }
    do {
      struct Args: Encodable, Sendable {
        let deviceToken: String
        enum CodingKeys: String, CodingKey { case deviceToken = "device_token" }
      }
      _ = try await ConvexAPI.app.mutation(
        "devices:unregisterPush", Args(deviceToken: token), as: ConvexAPI.Ignored.self)
    } catch {
      launchLog.error(
        "[APNs] Failed to unregister token: \(error.localizedDescription, privacy: .private)")
      // Usually offline. The session ends with this sign-out, so the removal is retried
      // without one when the app next has a connection.
      if let deviceId = UIDevice.current.identifierForVendor?.uuidString,
        let sessionId = AuthSessionManager.shared.localSession()?.clerkSessionId
      {
        PendingDeviceUnregistration(
          deviceId: deviceId, apnsToken: token, clerkSessionId: sessionId
        ).remember()
      }
    }
  }

  private func prefetchThreadMessageFromNotification(
    threadId: String,
    messageId: String?
  ) {
    Task { @MainActor in
      _ = await FriendNotificationMessagePrefetcher.shared.prefetchMessage(
        threadId: threadId,
        messageId: messageId
      )
    }
  }
}

// MARK: - UNUserNotificationCenterDelegate
extension AppDelegate: @preconcurrency UNUserNotificationCenterDelegate {
  private func shouldSuppressForegroundPresentation(for userInfo: [AnyHashable: Any]) -> Bool {
    let type = userInfo["type"] as? String ?? ""
    if type.hasPrefix("shared_shift_"),
      let ownerId = userInfo["owner_id"] as? String
    {
      return MainActor.assumeIsolated {
        SensitiveContentPresentationState.shared.activeSharedCalendarOwnerId == ownerId
      }
    }

    guard
      type == "thread_message" || type == "thread_typing" || type == "thread_reaction",
      let threadId = userInfo["thread_id"] as? String
    else {
      return false
    }

    return MainActor.assumeIsolated {
      // The Friends feed already shows a live typing indicator.
      if type == "thread_typing", FriendsMessagingRealtimeCoordinator.shared.isFriendsFeedVisible {
        return true
      }
      return SensitiveContentPresentationState.shared.activeFriendThreadId == threadId
    }
  }

  private func isForAnotherAccount(_ userInfo: [AnyHashable: Any]) -> Bool {
    NotificationRecipientPrivacy.isForAnotherAccount(
      userInfo: userInfo,
      storedUserId: WidgetAppGroup.sharedUserDefaults()?
        .string(forKey: WidgetAppGroup.signedInUserIdKey))
  }

  // Handle notification when app is in foreground
  func userNotificationCenter(
    _: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: (UNNotificationPresentationOptions) -> Void
  ) {
    let userInfo = notification.request.content.userInfo
    // Foreground pushes skip the notification service extension, so this repeats its check.
    if isForAnotherAccount(userInfo) || shouldSuppressForegroundPresentation(for: userInfo) {
      completionHandler([])
      return
    }

    if let chatToastPayload = InAppChatToastPayload(
      userInfo: userInfo,
      notificationTitle: notification.request.content.title,
      notificationBody: notification.request.content.body
    ) {
      NotificationCenter.default.post(
        name: .inAppChatToastRequested,
        object: chatToastPayload
      )
      completionHandler([])
      return
    }

    let type = userInfo["type"] as? String ?? ""
    if type.hasPrefix("shared_shift_") {
      completionHandler([.banner])
      return
    }

    // Show banner even when app is in foreground
    completionHandler([.banner, .sound])
  }

  // Handle notification tap
  func userNotificationCenter(
    _: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let userInfo = response.notification.request.content.userInfo
    // A notification that outlived its account must not open, read or send anything as the
    // account signed in now. A typed reply is reported, so it isn't lost without a word.
    if isForAnotherAccount(userInfo) {
      guard response.actionIdentifier == NotificationService.threadMessageReplyActionIdentifier
      else {
        completionHandler()
        return
      }
      let replyText = (response as? UNTextInputNotificationResponse)?.userText ?? ""
      Task { @MainActor in
        await NotificationService.shared.reportQuickReplyNotSent(body: replyText)
        completionHandler()
      }
      return
    }
    let type = userInfo["type"] as? String ?? ""

    if type == "thread_message",
      let threadId = userInfo["thread_id"] as? String
    {
      let messageId = userInfo["message_id"] as? String

      switch response.actionIdentifier {
      case NotificationService.threadMessageMarkReadActionIdentifier:
        Task { @MainActor in
          if let messageId, !messageId.isEmpty {
            await NotificationService.shared.handleThreadMessageMarkRead(
              threadId: threadId,
              messageId: messageId
            )
          }
          completionHandler()
        }
        return

      case NotificationService.threadMessageReplyActionIdentifier:
        let replyText = (response as? UNTextInputNotificationResponse)?.userText ?? ""
        Task { @MainActor in
          await NotificationService.shared.handleThreadMessageReply(
            threadId: threadId,
            messageId: messageId,
            body: replyText
          )
          completionHandler()
        }
        return

      default:
        break
      }
    }

    let deepLink = AppDeepLinkResolver.resolve(notificationUserInfo: userInfo)
    var chatThreadId: String?
    if case .friendChat(let threadId, let messageId, _, _, _) = deepLink {
      chatThreadId = threadId
      prefetchThreadMessageFromNotification(threadId: threadId, messageId: messageId)
    }
    // Links outside the app, such as itms-apps:// or https://, open in the system.
    var externalURL: URL?
    if let deeplink = userInfo["deeplink"] as? String, let url = URL(string: deeplink),
      url.scheme != "tidex"
    {
      externalURL = url
    }

    Task { @MainActor in
      if let deepLink {
        // iOS calls this while it is still animating the app open. A navigation push started
        // then can freeze halfway, leaving a blank screen and an empty toolbar pill.
        await Self.waitUntilApplicationIsActive()
        AppCoordinator.shared.pendingDeepLink = deepLink
        if let chatThreadId {
          await NotificationService.shared.clearDeliveredFriendChatNotifications(for: chatThreadId)
        }
      } else if let externalURL {
        await UIApplication.shared.open(externalURL)
      }
    }

    completionHandler()
  }

  @MainActor
  private static func waitUntilApplicationIsActive() async {
    let activations = NotificationCenter.default.notifications(
      named: UIApplication.didBecomeActiveNotification
    )
    guard UIApplication.shared.applicationState != .active else { return }
    for await _ in activations { return }
  }
}
