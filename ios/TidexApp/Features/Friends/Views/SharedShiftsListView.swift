import SwiftUI
import UIKit
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "SharedShiftsListView")

/// List of shared shifts from a specific sharer for the selected month
struct SharedShiftsListView: View {
  let sharer: SharedUser
  let shifts: [ShiftWithComputations]
  /// Shifts recorded just outside the visible calendar days. In the viewer's time zone they can
  /// start on a visible day.
  var boundaryShifts: [ShiftWithComputations] = []
  let jobs: [SharedJob]
  let year: Int
  let month: Int
  let phase: MonthTransitionPhase?
  let isLoading: Bool
  let isContentReady: Bool
  var ownerTimeZone: String?
  /// The friend's current or next shift, from the friends list preview.
  var nextShift: SharedShiftData?

  /// Dates to highlight from notification deeplink
  var highlightDates: Set<String> = []

  /// Shift IDs to highlight from notification deeplink (more precise than dates)
  var highlightShiftIds: Set<String> = []

  /// Whether superimpose mode is active
  var isSuperimposing: Bool = false

  /// User's own shift hours by date (for superimpose feature)
  var userHoursByDate: [String: HoursData]?

  /// User's own raw shifts by date (for precise overlap indicators)
  var userShiftsByDate: [String: [ShiftRow]]?

  /// User's own earnings by date (for superimpose feature in earnings mode)
  var userEarningsByDate: [String: CalendarEarningsData]?

  /// Shows or hides the viewer's own shifts on the calendar.
  var onToggleSuperimpose: (() -> Void)?
  var onPreviousMonth: (() -> Void)?
  var onNextMonth: (() -> Void)?

  var onSendToChatCompleted: ((SendShiftToChatResult) -> Void)?

  @Environment(\.userCurrency) private var currency
  @Environment(\.isSceneCaptured) private var isSceneCaptured
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric(relativeTo: .largeTitle) private var emptyIconSize: CGFloat = 48

  // View mode toggle (synced with Shifts tab)
  @AppStorage("shiftsViewMode") private var showListView = false

  @AppStorage(SharedScheduleTimeDisplay.storageKey)
  private var timeDisplay = SharedScheduleTimeDisplay.viewer

  // Sheet state for shift details (using item-based presentation to fix first-tap bug)
  @State private var selectedShift: ShiftWithComputations?
  @State private var pendingSendToChatResult: SendShiftToChatResult?
  @State private var dayShifts: SharedDayShifts?
  @State private var dayShiftsContentHeight = ContentSizedSheetMetrics.defaultContentHeight
  /// The day list closes before the details sheet can open, so it opens from `onDismiss`.
  @State private var pendingDetailsShift: ShiftWithComputations?

  /// Tabs and pushed screens keep this view alive while something else is on screen.
  @State private var isOnScreen = false

  // Screenshot bubble state
  @State private var screenshotFeedback = ScreenshotNotificationFeedback()

  private var jobsById: [String: SharedJob] {
    Dictionary(uniqueKeysWithValues: jobs.map { ($0.id, $0) })
  }

  private var showJobIndicator: Bool {
    jobs.count > 1
  }

  private var timeControl: SharedScheduleTimeControl {
    guard isContentReady else { return .none }
    return SharedScheduleProjection.control(
      shifts: shifts + boundaryShifts, scheduleZone: ownerTimeZone)
  }

  /// The clock the schedule shows. Superimposing lays the friend's shifts over the viewer's own
  /// calendar, so it uses the viewer's clock.
  private var effectiveTimeDisplay: SharedScheduleTimeDisplay {
    isSuperimposing && !showListView ? .viewer : timeDisplay
  }

  private var shiftCard: FriendShiftDayCard? {
    guard let nextShift,
      let interval = SharedShiftInterval(
        date: nextShift.shift_date, startTime: nextShift.start_time,
        endTime: nextShift.end_time, timeZoneIdentifier: nextShift.ownerTimeZone)
    else { return nil }
    let showsTheirClock = timeControl == .choice && effectiveTimeDisplay == .schedule
    return FriendShiftDayCard(
      interval: interval, zone: showsTheirClock ? interval.timeZone : .current)
  }

  /// The shifts as the schedule shows them, dated in the viewer's zone when that is the choice.
  private var shownShifts: [ShiftWithComputations] {
    guard timeControl == .choice, effectiveTimeDisplay == .viewer else { return shifts }
    let visibleRange = Date.visibleCalendarRange(year: year, month: month)
    return SharedScheduleProjection.viewerDated(
      shifts + boundaryShifts, scheduleZone: ownerTimeZone,
      visibleDates: visibleRange.start.toISODateString()...visibleRange.end.toISODateString())
  }

  private func currency(of shift: ShiftWithComputations) -> String {
    shift.shift.job_id.flatMap { jobsById[$0]?.currency } ?? currency
  }

  /// A total can only add up one currency: the friend's default job's when they worked in it,
  /// otherwise the one the first shift is paid in.
  private var totalsCurrency: String {
    let used = shifts.map { currency(of: $0) }
    let preferred = jobs.first { $0.is_default == true }?.currency ?? currency
    return used.contains(preferred) ? preferred : used.first ?? preferred
  }

  private var leftOutOfTotalIds: Set<String> {
    let totalsCurrency = totalsCurrency
    let otherCurrency = (shifts + boundaryShifts).filter { currency(of: $0) != totalsCurrency }
    return excludedFromTotalIds.union(otherCurrency.map(\.id))
  }

  /// Overlapping shifts count once, as in the friend's own totals. Without pay there is no
  /// total to leave a shift out of.
  private var excludedFromTotalIds: Set<String> {
    guard sharer.showEarnings else { return [] }
    return ConflictExclusion.buildExcludedShiftIds(shifts: shifts + boundaryShifts)
  }

  /// A shown shift may be a copy dated for the viewer. The details sheet takes the recorded one.
  private func select(_ shown: ShiftWithComputations) {
    selectedShift = (shifts + boundaryShifts).first { $0.id == shown.id } ?? shown
  }

  private func showDayDetails(_ shownShifts: [ShiftWithComputations]) {
    guard shownShifts.count > 1 else {
      if let shift = shownShifts.first { select(shift) }
      return
    }
    dayShiftsContentHeight = ContentSizedSheetMetrics.estimatedCardListContentHeight(
      cardCount: shownShifts.count, includesSummaryHeader: false)
    dayShifts = SharedDayShifts(shifts: shownShifts)
  }

  private func timeContext(for shift: ShiftWithComputations) -> SharedShiftTimeContext? {
    guard
      let interval = SharedScheduleProjection.interval(of: shift, scheduleZone: ownerTimeZone),
      interval.differs()
    else { return nil }
    return SharedShiftTimeContext(
      interval: interval, display: effectiveTimeDisplay, friendName: sharer.firstNameOnly)
  }

  var body: some View {
    GeometryReader { _ in
      ZStack {
        TidexAppBackground()

        if !isContentReady, shifts.isEmpty {
          Color.clear
        } else if isLoading, shifts.isEmpty {
          loadingState
        } else if showListView {
          shiftListContent
        } else {
          calendarContent
        }

        screenshotBubbleOverlay
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .animation(.none, value: showListView)
    // Using .sheet(item:) guarantees data availability when sheet presents
    .sheet(
      item: $selectedShift,
      onDismiss: {
        guard let pendingSendToChatResult else { return }
        self.pendingSendToChatResult = nil
        onSendToChatCompleted?(pendingSendToChatResult)
      }
    ) { shift in
      let shiftJob = showJobIndicator ? shift.shift.job_id.flatMap { jobsById[$0] } : nil
      ShiftDetailsSheet(
        shift: shift,
        jobName: shiftJob?.name,
        jobColorHex: shiftJob?.color,
        onDelete: nil,
        onSendToChatCompleted: { result in
          pendingSendToChatResult = result
          selectedShift = nil
        },
        snapshotShareContext: .shared(owner: sharer),
        sharedTime: timeContext(for: shift)
      )
      .userCurrency(shiftJob?.currency ?? currency)
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
    .sheet(
      item: $dayShifts,
      onDismiss: {
        guard let pendingDetailsShift else { return }
        self.pendingDetailsShift = nil
        select(pendingDetailsShift)
      }
    ) { day in
      SharedDayShiftsSheet(
        shifts: day.shifts, measuredContentHeight: $dayShiftsContentHeight
      ) { shift in
        shiftRow(shift) {
          pendingDetailsShift = shift
          dayShifts = nil
        }
      }
      .presentationDetents([
        .height(ContentSizedSheetMetrics.detentHeight(for: dayShiftsContentHeight))
      ])
      .presentationDragIndicator(.visible)
    }
    .onAppear { isOnScreen = true }
    .onDisappear { isOnScreen = false }
    // Detect screenshots and notify the sharer
    .onReceive(
      NotificationCenter.default.publisher(for: UIApplication.userDidTakeScreenshotNotification)
    ) { _ in
      guard isOnScreen else { return }
      Task {
        await reportScreenshot()
      }
    }
    .onChange(of: isSceneCaptured) { wasCaptured, isCaptured in
      guard isOnScreen, isCaptured, !wasCaptured else { return }
      Task {
        await reportScreenshot()
      }
    }
  }
}

extension SharedShiftsListView {
  // MARK: - Calendar View

  private var calendarContent: some View {
    CalendarPageLayout(
      // The month's controls always end with the button that shows the viewer's own shifts.
      pinsControlsToBottom: true,
      onSwipeLeft: {
        AppearanceTracker.shared.reset()
        onNextMonth?()
      },
      onSwipeRight: {
        AppearanceTracker.shared.reset()
        onPreviousMonth?()
      }
    ) { pinsControls in
      calendarView(pinsControls: pinsControls)
    } emptyContent: {
      EmptyView()
    }
    .animation(reduceMotion ? nil : .spring(duration: 0.4, bounce: 0.15), value: isSuperimposing)
  }

  private func calendarView(pinsControls: Bool) -> some View {
    SharedShiftsCalendarView(
      shifts: shownShifts,
      jobs: jobs,
      year: year,
      month: month,
      phase: phase,
      currency: totalsCurrency,
      showEarnings: sharer.showEarnings,
      friendFirstName: sharer.firstNameOnly,
      recordedShifts: shifts + boundaryShifts,
      excludedFromTotalIds: leftOutOfTotalIds,
      canMarkOverlap: timeControl == .none
        || (timeControl == .choice && effectiveTimeDisplay == .viewer),
      timeControl: timeControl,
      timeDisplay: $timeDisplay,
      pinsActionBarToBottom: pinsControls,
      shiftCard: shiftCard,
      highlightDates: highlightDates,
      highlightShiftIds: highlightShiftIds,
      isSuperimposing: isSuperimposing,
      userHoursByDate: userHoursByDate,
      userShiftsByDate: userShiftsByDate,
      userEarningsByDate: userEarningsByDate,
      onToggleSuperimpose: onToggleSuperimpose,
      onDayDetails: showDayDetails
    )
  }

  /// Shows pay only when the friend shares earnings.
  private func shiftRow(
    _ shift: ShiftWithComputations, onTap: @escaping () -> Void
  ) -> some View {
    let shiftJob = shift.shift.job_id.flatMap { jobsById[$0] }
    let rowCurrency = shiftJob?.currency ?? currency
    return ShiftRowCard(
      shift: shift,
      isToday: shift.shiftDate == todayISO(),
      excludedFromTotal: excludedFromTotalIds.contains(shift.id),
      showJobIndicator: showJobIndicator,
      jobName: shiftJob?.name,
      jobColorHex: shiftJob?.color,
      amountTextOverride: sharer.showEarnings
        ? nil
        : CurrencyConfig.formatEmpty(currency: rowCurrency),
      onTap: onTap
    )
    .userCurrency(rowCurrency)
  }

  @ViewBuilder
  private var screenshotBubbleOverlay: some View {
    if screenshotFeedback.showsBubble {
      VStack {
        screenshotBubble
          .onTapGesture {
            dismissScreenshotBubble()
          }
          .accessibilityAddTraits(.isButton)
          .transition(
            .asymmetric(
              insertion: reduceMotion ? .opacity : .scale.combined(with: .opacity),
              removal: .opacity
            ))
        Spacer()
      }
      .padding(.top, Spacing.md)
    }
  }

  // MARK: - List View

  /// Shifts grouped by ISO week for list display
  private var weekGroups:
    [(weekKey: String, weekNumber: Int, total: Double, shifts: [ShiftWithComputations])]
  {
    var calendar = Calendar(identifier: .iso8601)
    calendar.firstWeekday = 2
    calendar.minimumDaysInFirstWeek = 4

    var weekMap: [String: (weekNumber: Int, total: Double, shifts: [ShiftWithComputations])] =
      [:]
    let excludedIds = leftOutOfTotalIds

    for shift in shownShifts {
      guard let date = Date.fromISODateString(shift.shiftDate) else { continue }
      let weekOfYear = calendar.component(.weekOfYear, from: date)
      let yearForWeek = calendar.component(.yearForWeekOfYear, from: date)
      let weekKey = "\(yearForWeek)-W\(String(format: "%02d", weekOfYear))"
      let pay =
        excludedIds.contains(shift.id) ? 0 : shift.taxEnabled ? shift.netPay : shift.grossPay

      if var existing = weekMap[weekKey] {
        existing.shifts.append(shift)
        existing.total += pay
        weekMap[weekKey] = existing
      } else {
        weekMap[weekKey] = (weekNumber: weekOfYear, total: pay, shifts: [shift])
      }
    }

    return weekMap.map {
      (
        weekKey: $0.key, weekNumber: $0.value.weekNumber, total: $0.value.total,
        shifts: $0.value.shifts
      )
    }
    .sorted { $0.weekKey < $1.weekKey }
  }

  @ViewBuilder
  private var shiftListContent: some View {
    if shownShifts.isEmpty {
      VStack(spacing: Spacing.md) {
        Image(systemName: "calendar.badge.minus")
          .font(.system(size: emptyIconSize))
          .foregroundStyle(Color.tidexTextMuted)
          .accessibilityHidden(true)
        Text(.shiftsEmptyNoShiftsThisMonth)
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      List {
        if timeControl != .none {
          SharedScheduleTimeControlView(
            control: timeControl, friendName: sharer.firstNameOnly, display: $timeDisplay
          )
          .listRowInsets(.top, 8)
          .listRowInsets(.bottom, 4)
          .listRowBackground(Color.clear)
          .listRowSeparator(.hidden)
        }
        ForEach(weekGroups, id: \.weekKey) { weekGroup in
          Section {
            ForEach(weekGroup.shifts) { shift in
              shiftRow(shift) { select(shift) }
                .listRowInsets(.top, 4)
                .listRowInsets(.bottom, 4)
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
          } header: {
            WeekHeaderView(
              weekNumber: weekGroup.weekNumber,
              total: weekGroup.total,
              totalTextOverride: sharer.showEarnings
                ? nil
                : CurrencyConfig.formatEmpty(currency: totalsCurrency)
            )
            .userCurrency(totalsCurrency)
            .listRowInsets(.top, 8)
            .listRowInsets(.bottom, 4)
            .listRowBackground(Color.clear)
          }
        }
      }
      .listStyle(.plain)
      .scrollContentBackground(.hidden)
      .background(Color.clear)
      .contentMargins(.bottom, MonthPickerLayout.totalBottomInset + Spacing.md, for: .scrollContent)
    }
  }

  // MARK: - Screenshot Detection

  /// Reports to the sharer that their shifts were captured
  private func reportScreenshot() async {
    // Debug builds ignore screenshots so development screenshots don't notify sharers
    #if DEBUG
      return
    #else
      logger.info("Screen capture detected while viewing \(sharer.firstName ?? "friend")'s shifts")

      screenshotFeedback.showBubble()

      do {
        try await ScreenshotNotificationService.shared.reportScreenshot(sharerId: sharer.id)
        logger.info("Screenshot notification sent successfully")
        await screenshotFeedback.markSent()
      } catch {
        // Silently fail - don't interrupt user experience for notification failures
        logger.error("Failed to report screenshot: \(error.localizedDescription)")
      }
    #endif
  }

  /// Dismisses the screenshot bubble
  private func dismissScreenshotBubble() {
    screenshotFeedback.dismiss()
  }

  /// Screenshot notification bubble (matches SyncStatusIndicator styling)
  private var screenshotBubble: some View {
    ScreenshotNotificationBubble(
      notifiedName: sharer.firstNameOnly,
      showNotifiedIcon: screenshotFeedback.showsNotifiedIcon,
      bellShakeTrigger: screenshotFeedback.bellShakeTrigger
    )
  }

  // MARK: - States

  private var loadingState: some View {
    VStack(spacing: Spacing.md) {
      ProgressView()
        .scaleEffect(1.2)

      Text(.sharingLoadingShifts)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextMuted)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .padding(.vertical, 60)
  }
}

#Preview {
  SharedShiftsListView(
    sharer: SharedUser(
      id: "1",
      email: "john@example.com",
      phone: nil,
      firstName: "John Doe",
      profilePictureUrl: nil,
      oauthAvatarUrl: nil,
      sharedAt: "2025-01-01",
      showEarnings: true,
      hidden: false
    ),
    shifts: [],
    jobs: [],
    year: 2_025,
    month: 1,
    phase: nil,
    isLoading: false,
    isContentReady: true
  )
  .background(Color.tidexBackground)
  .environment(\.userCurrency, "kr")
}
