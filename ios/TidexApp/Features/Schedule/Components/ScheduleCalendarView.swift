import SwiftUI
import TipKit
import UIKit

// MARK: - Shifts Calendar View

/// Full-featured calendar for the Shifts tab
/// Shows shift times or earnings per day, ISO week numbers, and monthly totals
/// Tap opens a day. Long press then drag selects every day with shifts it passes.
/// While any day is selected, taps toggle days instead of opening them.
struct ShiftsCalendarView: View {  // swiftlint:disable:this explicit_acl explicit_top_level_acl type_body_length
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  private let appearanceManager = AppearanceManager.shared

  let shifts: [ShiftWithComputations]
  let eventCoverageByDate: [String: [EventPresentation]]
  let presentation: ShiftsCalendarPresentation
  let month: Date
  let year: Int
  let monthNumber: Int  // 1-12
  let currency: String
  let showEarnings: Bool
  let jobs: [Job]
  let showsActionBar: Bool
  /// Puts the action bar at the bottom of the space this view is given, above the month picker.
  let pinsActionBarToBottom: Bool

  /// Transition phase for header text animations
  var phase: MonthTransitionPhase?

  // Day tap callback: opens the day, or toggles it in selection mode
  var onDayTapped: ((String, [ShiftWithComputations]) -> Void)?
  var onSwipeLeft: (() -> Void)?
  var onSwipeRight: (() -> Void)?

  // Selection state bindings from ViewModel
  @Binding var selectedDates: Set<String>

  /// Whether delete confirmation is active
  let confirmingDelete: Bool

  /// Whether deletion is in progress
  let isDeleting: Bool

  /// Selected earnings from ViewModel (computed across all months)
  let selectedEarnings: (net: Double, gross: Double)?
  let selectedCurrencyAggregate: JobCurrencyAggregateResolution?

  /// Whether any selected shift has tax enabled
  let selectedHasTaxEnabled: Bool

  // Action callbacks
  var onDelete: (() -> Void)?
  var onConfirmDelete: (() -> Void)?
  var onCancelDelete: (() -> Void)?
  var onCopy: (() -> Void)?
  var onDetails: (() -> Void)?
  var onEdit: (() -> Void)?
  var onMove: (() -> Void)?
  var onClearSelection: (() -> Void)?

  // Long press + drag callback with the full new selection. Nil disables drag selection.
  var onDragSelect: ((Set<String>) -> Void)?

  // Empty day tap callback (for navigating to add shift with date)
  var onEmptyDayTapped: ((_ dateISO: String?) -> Void)?

  // Copy/Move mode state
  let isCopyMode: Bool
  let isMoveMode: Bool
  let isCopying: Bool
  let isMoving: Bool
  let copyTargetDates: Set<String>
  let copyPreviewEarnings: [String: CalendarEarningsData]
  let copyPreviewConflictDates: Set<String>

  // Copy/Move callbacks
  var onCopyToDate: ((String) -> Void)?
  var onFinishCopy: (() -> Void)?
  var onMoveToDate: ((String) -> Void)?
  var onCancelCopyMove: (() -> Void)?

  // Selection mode is on while any day is selected. Taps then toggle days instead of opening them.
  private var isSelectionModeEnabled: Bool {
    !selectedDates.isEmpty
  }

  // Newly added dates for celebration highlighting
  var newlyAddedDates: Set<String> = []

  // Dates to highlight from widget deeplinks or post-add navigation.
  var deepLinkHighlightDates: Set<String>

  // Dates that have shift conflicts (overlapping shifts)
  var conflictDates: Set<String> = []

  // Shift IDs that should be excluded from totals (conflicting shifts)
  var excludedFromTotalIds: Set<String> = []

  /// Shown under the grid while no days are selected and nothing is being copied or moved.
  var shiftCard: NextShiftDayCard?

  @State private var isSelectionTipAvailable = false

  @State private var viewMode = CalendarViewMode.load()  // swiftlint:disable:this explicit_type_interface line_length type_contents_order
  @State private var showSingleSelectionDeleteConfirm = false
  @State private var showMultiSelectionDeleteConfirm = false
  @State private var showMixedCurrencyBreakdownPopover = false

  private struct DayJobTimeColors {
    let start: Color
    let end: Color
  }

  // MARK: - Gesture State

  /// Active long press + drag selection
  @State private var dragSelection: CalendarDragSelection?

  // Haptic feedback for UI interactions (non-gesture haptics)
  private let toggleHaptic = UIImpactFeedbackGenerator(style: .light)
  private let warningHaptic = UINotificationFeedbackGenerator()

  private let calendar = Calendar.gregorianCurrent
  private let selectionTip = ShiftSelectionTip()

  init(
    shifts: [ShiftWithComputations],
    eventCoverageByDate: [String: [EventPresentation]] = [:],
    presentation: ShiftsCalendarPresentation = .empty(),
    month: Date,
    year: Int,
    monthNumber: Int,
    currency: String,
    showEarnings: Bool,
    jobs: [Job],
    showsActionBar: Bool = true,
    pinsActionBarToBottom: Bool = false,
    phase: MonthTransitionPhase? = nil,
    onDayTapped: ((String, [ShiftWithComputations]) -> Void)? = nil,
    onSwipeLeft: (() -> Void)? = nil,
    onSwipeRight: (() -> Void)? = nil,
    selectedDates: Binding<Set<String>>,
    confirmingDelete: Bool,
    isDeleting: Bool,
    selectedEarnings: (net: Double, gross: Double)?,
    selectedCurrencyAggregate: JobCurrencyAggregateResolution?,
    selectedHasTaxEnabled: Bool,
    onDelete: (() -> Void)? = nil,
    onConfirmDelete: (() -> Void)? = nil,
    onCancelDelete: (() -> Void)? = nil,
    onCopy: (() -> Void)? = nil,
    onDetails: (() -> Void)? = nil,
    onEdit: (() -> Void)? = nil,
    onMove: (() -> Void)? = nil,
    onClearSelection: (() -> Void)? = nil,
    onDragSelect: ((Set<String>) -> Void)? = nil,
    onEmptyDayTapped: ((_ dateISO: String?) -> Void)? = nil,
    isCopyMode: Bool,
    isMoveMode: Bool,
    isCopying: Bool,
    isMoving: Bool,
    copyTargetDates: Set<String> = [],
    copyPreviewEarnings: [String: CalendarEarningsData] = [:],
    copyPreviewConflictDates: Set<String> = [],
    onCopyToDate: ((String) -> Void)? = nil,
    onFinishCopy: (() -> Void)? = nil,
    onMoveToDate: ((String) -> Void)? = nil,
    onCancelCopyMove: (() -> Void)? = nil,
    newlyAddedDates: Set<String> = [],
    deepLinkHighlightDates: Set<String> = [],
    conflictDates: Set<String> = [],
    excludedFromTotalIds: Set<String> = [],
    shiftCard: NextShiftDayCard? = nil
  ) {
    self.shifts = shifts
    self.eventCoverageByDate = eventCoverageByDate
    self.presentation = presentation
    self.month = month
    self.year = year
    self.monthNumber = monthNumber
    self.currency = currency
    self.showEarnings = showEarnings
    self.jobs = jobs
    self.showsActionBar = showsActionBar
    self.pinsActionBarToBottom = pinsActionBarToBottom
    self.phase = phase
    self.onDayTapped = onDayTapped
    self.onSwipeLeft = onSwipeLeft
    self.onSwipeRight = onSwipeRight
    _selectedDates = selectedDates
    self.confirmingDelete = confirmingDelete
    self.isDeleting = isDeleting
    self.selectedEarnings = selectedEarnings
    self.selectedCurrencyAggregate = selectedCurrencyAggregate
    self.selectedHasTaxEnabled = selectedHasTaxEnabled
    self.onDelete = onDelete
    self.onConfirmDelete = onConfirmDelete
    self.onCancelDelete = onCancelDelete
    self.onCopy = onCopy
    self.onDetails = onDetails
    self.onEdit = onEdit
    self.onMove = onMove
    self.onClearSelection = onClearSelection
    self.onDragSelect = onDragSelect
    self.onEmptyDayTapped = onEmptyDayTapped
    self.isCopyMode = isCopyMode
    self.isMoveMode = isMoveMode
    self.isCopying = isCopying
    self.isMoving = isMoving
    self.copyTargetDates = copyTargetDates
    self.copyPreviewEarnings = copyPreviewEarnings
    self.copyPreviewConflictDates = copyPreviewConflictDates
    self.onCopyToDate = onCopyToDate
    self.onFinishCopy = onFinishCopy
    self.onMoveToDate = onMoveToDate
    self.onCancelCopyMove = onCancelCopyMove
    self.newlyAddedDates = newlyAddedDates
    self.deepLinkHighlightDates = deepLinkHighlightDates
    self.conflictDates = conflictDates
    self.excludedFromTotalIds = excludedFromTotalIds
    self.shiftCard = shiftCard
  }

  // MARK: - Computed Data

  /// Earnings by ISO date string (excludes conflicting shifts)
  private var earningsByDate: [String: CalendarEarningsData] {
    presentation.earningsByDate
  }

  /// Hours by ISO date string
  private var hoursByDate: [String: HoursData] {
    presentation.hoursByDate
  }

  /// Shifts grouped by ISO date string
  private var shiftsByDate: [String: [ShiftWithComputations]] {
    presentation.shiftsByDate
  }

  private var jobsById: [String: Job] {
    presentation.jobsById
  }

  private var defaultJobId: String? {
    presentation.defaultJobId
  }

  private var hasMultipleActiveJobs: Bool {
    presentation.hasMultipleActiveJobs
  }

  private var shouldUseWorkplaceCalendarColors: Bool {
    appearanceManager.calendarContentColorStyle.usesWorkplaceColors
  }

  private var dayJobTimeColorsByDate: [String: DayJobTimeColors] {
    guard shouldUseWorkplaceCalendarColors, hasMultipleActiveJobs else {
      return [:]
    }

    var result: [String: DayJobTimeColors] = [:]

    for (dateISO, shiftsOnDay) in shiftsByDate {
      guard let span = DayShiftSpan(shiftsOnDay, start: { $0.startTime }, end: { $0.endTime }),
        let start = resolvedJobColor(for: span.opening)
      else {
        continue
      }
      result[dateISO] = DayJobTimeColors(
        start: start,
        end: resolvedJobColor(for: span.closing) ?? start
      )
    }

    return result
  }

  private var multiDeleteConfirmTitle: String {
    String(localized: .shiftsMultiDeleteConfirmTitle(deleteTargetCount))
  }

  private var multiDeleteConfirmMessage: String {
    deleteConfirmMessage
  }

  private var singleDeleteConfirmTitle: String {
    deleteTargetCount == 1
      ? String(localized: .shiftsDeleteConfirmTitle)
      : String(localized: .shiftsMultiDeleteConfirmTitle(deleteTargetCount))
  }

  private var singleDeleteConfirmMessage: String {
    deleteConfirmMessage
  }

  private var deleteConfirmMessage: String {
    let count = deleteTargetCount
    let message =
      count == 1
      ? String(localized: .shiftsDeleteConfirmMessage)
      : String(localized: .shiftsDeleteConfirmPluralMessage(count))
    guard selectionIncludesRecurringShift else { return message }
    return message + " " + String(localized: .shiftsDeleteConfirmRecurringNote)
  }

  /// Recurring shifts in a selection are only removed on the selected dates.
  private var selectionIncludesRecurringShift: Bool {
    shifts.contains { selectedDates.contains($0.shiftDate) && $0.shift.recurring_id != nil }
  }

  private var deleteTargetCount: Int {
    let selectedShiftCount = shifts.filter { selectedDates.contains($0.shiftDate) }.count
    return max(selectedShiftCount, selectedDates.count)
  }

  // MARK: - Body

  var body: some View {
    VStack(spacing: 0) {
      CalendarHeaderRow(
        totals: headerTotals,
        selectionCount: selectedDates.count >= 2 ? selectedDates.count : nil,
        secondaryStyle: headerSecondaryStyle,
        secondaryCurrency: selectedDates.isEmpty ? nil : selectedCurrencyAggregate?.primary.currency
      )
      .userCurrency(headerDisplayCurrency)
      .contentShape(Rectangle())
      .onTapGesture(perform: toggleMixedCurrencyBreakdown)
      .accessibilityAddTraits(canShowMixedCurrencyBreakdown ? .isButton : [])
      .accessibilityHint(
        canShowMixedCurrencyBreakdown
          ? Text(.shiftsAccessibilityCurrencyBreakdownHint) : Text(verbatim: "")
      )
      .accessibilityAction(.default, toggleMixedCurrencyBreakdown)
      .popover(isPresented: $showMixedCurrencyBreakdownPopover) {
        MixedCurrencyBreakdownPopover(entries: activeCurrencyAggregate?.secondary ?? [])
          .presentationCompactAdaptation(.popover)
      }

      CalendarWeekdayHeader()
        .padding(.bottom, Spacing.xs)

      calendarGrid

      if showsActionBar {
        actionBarSlot
      }
    }
    .onChange(of: selectedDates) { _, _ in
      showMixedCurrencyBreakdownPopover = false
    }
    .task {
      for await status in selectionTip.statusUpdates {
        if case .available = status {
          isSelectionTipAvailable = true
        } else {
          isSelectionTipAvailable = false
        }
      }
    }
  }

  private func toggleMixedCurrencyBreakdown() {
    guard canShowMixedCurrencyBreakdown else {
      return
    }
    toggleHaptic.impactOccurred()
    showMixedCurrencyBreakdownPopover.toggle()
  }

  // MARK: - Header Data

  private var headerTotals: CalendarHeaderTotals? {
    guard showEarnings else {
      return nil
    }

    if isCopyMode, !copyPreviewEarnings.isEmpty {
      return copyPreviewHeaderTotals
    }

    // The month total stays on the leading side. While dates are selected, the trailing side
    // shows the selection total instead of the month's before-tax amount.
    let aggregate = monthlyCurrencyAggregate
    let primaryAmount = aggregate.primary.displayAmount > 0 ? aggregate.primary.displayAmount : nil
    let secondaryAmount: Double?

    if selectedDates.isEmpty {
      secondaryAmount =
        (!aggregate.hasMixedCurrency && aggregate.primary.hasTaxEnabled
          && aggregate.primary.grossAmount > 0
          && aggregate.primary.grossAmount != aggregate.primary.displayAmount)
        ? aggregate.primary.grossAmount : nil
    } else {
      secondaryAmount = selectionTotal
    }

    return CalendarHeaderTotals(
      primary: primaryAmount,
      secondary: secondaryAmount
    )
  }

  /// Selection total after tax when tax is on, otherwise before tax.
  private var selectionTotal: Double? {
    let amount: Double
    if let aggregate = selectedCurrencyAggregate {
      amount = aggregate.primary.displayAmount
    } else if let earnings = selectedEarnings {
      amount = selectedHasTaxEnabled ? earnings.net : earnings.gross
    } else {
      return nil
    }
    return amount > 0 ? amount : nil
  }

  private var copyPreviewHeaderTotals: CalendarHeaderTotals? {
    let existingByDate = earningsByDate.filter { dateISO, _ in
      isDateInDisplayedMonth(dateISO)
    }
    let previewByDate = copyPreviewEarnings.filter { dateISO, _ in
      isDateInDisplayedMonth(dateISO)
    }
    guard !previewByDate.isEmpty else {
      return nil
    }

    let totals = ConflictExclusion.combinedEarnings(
      existingByDate: existingByDate,
      previewByDate: previewByDate,
      conflictDates: copyPreviewConflictDates
    )
    guard totals.gross > 0 else {
      return nil
    }

    let baselineTotals = ConflictExclusion.combinedEarnings(
      existingByDate: existingByDate,
      previewByDate: [:],
      conflictDates: []
    )

    let primaryAmount = totals.hasTaxEnabled ? totals.net : totals.gross
    let baselinePrimary =
      baselineTotals.hasTaxEnabled ? baselineTotals.net : baselineTotals.gross
    let delta = max(primaryAmount - baselinePrimary, 0)

    return CalendarHeaderTotals(
      primary: primaryAmount,
      secondary: delta > 0 ? delta : nil,
      primaryIsAfterTax: totals.hasTaxEnabled
    )
  }

  private var headerSecondaryStyle: CalendarHeaderSecondaryStyle {
    if isCopyMode && !copyPreviewEarnings.isEmpty {
      return .delta
    }
    return selectedDates.isEmpty ? .detail : .selection
  }

  private func isDateInDisplayedMonth(_ dateISO: String) -> Bool {
    guard let date = Date.fromISODateString(dateISO) else {
      return false
    }
    let components = calendar.dateComponents([.year, .month], from: date)
    return components.year == year && components.month == monthNumber
  }

  private var monthlyCurrencyAggregate: JobCurrencyAggregateResolution {
    presentation.monthlyCurrencyAggregate
  }

  private var canShowMixedCurrencyBreakdown: Bool {
    showEarnings
      && activeCurrencyAggregate?.hasMixedCurrency == true
      && !(activeCurrencyAggregate?.secondary.isEmpty ?? true)
  }

  private var headerDisplayCurrency: String {
    monthlyCurrencyAggregate.primary.currency
  }

  private var activeCurrencyAggregate: JobCurrencyAggregateResolution? {
    if selectedDates.isEmpty {
      return monthlyCurrencyAggregate
    }
    return selectedCurrencyAggregate
  }

  // MARK: - Calendar Grid

  @ViewBuilder
  private var calendarGrid: some View {
    let days = CalendarGridHelper.daysInMonth(year: year, month: monthNumber)
    let shiftsByDate = self.shiftsByDate
    let earningsByDate = self.earningsByDate
    let hoursByDate = self.hoursByDate
    let dayJobTimeColorsByDate = self.dayJobTimeColorsByDate
    let currentTodayISO = todayISO()

    CalendarMonthGrid(days: days, monthTransitionPhase: phase) { dayInfo in
      calendarDayCell(
        dayInfo,
        lookups: CalendarDayLookups(
          shiftsByDate: shiftsByDate,
          earningsByDate: earningsByDate,
          hoursByDate: hoursByDate,
          dayJobTimeColorsByDate: dayJobTimeColorsByDate,
          todayISO: currentTodayISO
        )
      )
    }
    .coordinateSpace(name: "calendar")
    .overlay {
      GeometryReader { geometry in
        CalendarDragSelectOverlay(
          onTap: { location in
            Haptics.play(.selection)
            handleTap(at: location, geometry: geometry, days: days)
          },
          onDragSelect: onDragSelect == nil
            ? nil
            : { state, location in
              handleDragSelect(state, at: location, geometry: geometry, days: days)
            },
          onSwipeLeft: onSwipeLeft,
          onSwipeRight: onSwipeRight
        )
      }
    }
  }

  private struct CalendarDayLookups {
    let shiftsByDate: [String: [ShiftWithComputations]]
    let earningsByDate: [String: CalendarEarningsData]
    let hoursByDate: [String: HoursData]
    let dayJobTimeColorsByDate: [String: DayJobTimeColors]
    let todayISO: String
  }

  private struct CalendarDayState {
    let isToday: Bool
    let isSelected: Bool
    let isNewlyAdded: Bool
    let isDeepLinkHighlighted: Bool
    let hasConflict: Bool
  }

  /// A highlight marks a shift, so a day shows one only once its shifts have loaded.
  private func dayState(
    for dateISO: String?, todayISO: String, hasShifts: Bool
  ) -> CalendarDayState {
    CalendarDayState(
      isToday: dateISO == todayISO,
      isSelected: dateISO.map { selectedDates.contains($0) || copyTargetDates.contains($0) }
        ?? false,
      isNewlyAdded: hasShifts && dateISO.map { newlyAddedDates.contains($0) } ?? false,
      isDeepLinkHighlighted: hasShifts
        && dateISO.map { deepLinkHighlightDates.contains($0) } ?? false,
      hasConflict: dateISO.map {
        conflictDates.contains($0) || copyPreviewConflictDates.contains($0)
      } ?? false
    )
  }

  private func usesJobMetricColors(
    for dayInfo: CalendarDayInfo,
    state: CalendarDayState,
    hasShifts: Bool,
    hasJobColors: Bool
  ) -> Bool {
    shouldUseWorkplaceCalendarColors
      && hasMultipleActiveJobs
      && !dayInfo.isOutsideMonth
      && !state.isSelected
      && !state.isNewlyAdded
      && !state.isDeepLinkHighlighted
      && hasShifts
      && hasJobColors
  }

  @ViewBuilder
  private func calendarDayCell(_ dayInfo: CalendarDayInfo, lookups: CalendarDayLookups) -> some View
  {
    let shiftsOnDay = dayInfo.dateISO.flatMap { lookups.shiftsByDate[$0] } ?? []
    let eventsOnDay = dayInfo.dateISO.flatMap { eventCoverageByDate[$0] } ?? []
    let state = dayState(
      for: dayInfo.dateISO, todayISO: lookups.todayISO, hasShifts: !shiftsOnDay.isEmpty)
    let dayJobTimeColors = dayInfo.dateISO.flatMap { lookups.dayJobTimeColorsByDate[$0] }
    let shouldColorJobMetrics = usesJobMetricColors(
      for: dayInfo, state: state, hasShifts: !shiftsOnDay.isEmpty,
      hasJobColors: dayJobTimeColors != nil)

    CalendarDayCell(
      dayInfo: dayInfo,
      style: cellStyle(
        isToday: state.isToday,
        isSelected: state.isSelected,
        isNewlyAdded: state.isNewlyAdded,
        isDeepLinkHighlighted: state.isDeepLinkHighlighted,
        hasConflict: state.hasConflict
      ),
      content: cellContent(
        for: dayInfo,
        dayJobTimeColors: dayJobTimeColors,
        shouldColorJobMetrics: shouldColorJobMetrics,
        earningsByDate: lookups.earningsByDate,
        hoursByDate: lookups.hoursByDate
      ),
      eventIndicatorCount: eventsOnDay.count
    )
    // The default action runs the same logic as the coordinate tap overlay.
    .modifier(
      dayAccessibility(
        for: dayInfo, state: state, shiftsOnDay: shiftsOnDay,
        eventCount: eventsOnDay.count, earningsByDate: lookups.earningsByDate)
    )
  }

  private func dayAccessibility(
    for dayInfo: CalendarDayInfo,
    state: CalendarDayState,
    shiftsOnDay: [ShiftWithComputations],
    eventCount: Int,
    earningsByDate: [String: CalendarEarningsData]
  ) -> CalendarDayAccessibilityModifier {
    let dateISO = dayInfo.dateISO
    var toggleSelectionAction: (() -> Void)?
    if let dateISO, canToggleSelection(of: dateISO) {
      toggleSelectionAction = { toggleSelection(of: dateISO) }
    }
    return CalendarDayAccessibilityModifier(
      label: dayAccessibilityLabel(
        dateISO: dateISO, state: state, shiftsOnDay: shiftsOnDay,
        earnings: dateISO.flatMap { earningsByDate[$0] }, eventCount: eventCount),
      isSelected: state.isSelected,
      isHidden: dateISO == nil || dayInfo.isOutsideMonth,
      onActivate: {
        guard let dateISO else { return }
        Haptics.play(.selection)
        activateDay(dateISO)
      },
      // Long press then drag is the only pointer way to select days, so offer it as an action.
      onToggleSelection: toggleSelectionAction
    )
  }

  private func canToggleSelection(of dateISO: String) -> Bool {
    onDragSelect != nil && !isCopyMode && !isMoveMode && shiftsByDate[dateISO]?.isEmpty == false
  }

  private func toggleSelection(of dateISO: String) {
    var updated = selectedDates
    if !updated.insert(dateISO).inserted {
      updated.remove(dateISO)
    }
    Haptics.play(.selection)
    onDragSelect?(updated)
  }

  private func dayAccessibilityLabel(
    dateISO: String?,
    state: CalendarDayState,
    shiftsOnDay: [ShiftWithComputations],
    earnings: CalendarEarningsData?,
    eventCount: Int
  ) -> Text {
    guard let date = dateISO.flatMap({ Date.fromISODateString($0) }) else {
      return Text(verbatim: "")
    }
    var parts: [String] = [
      date.formatted(
        .dateTime.weekday(.wide).day().month(.wide).locale(.appLocale).calendar(.gregorian))
    ]
    if state.isToday {
      parts.append(String(localized: .commonToday))
    }
    parts += shiftAccessibilityParts(shiftsOnDay: shiftsOnDay, earnings: earnings)
    if state.hasConflict {
      parts.append(String(localized: .shiftsAccessibilityConflict))
    }
    if eventCount > 0 {
      parts.append(String(localized: .calendarAccessibilityEventCount(eventCount)))
    }
    return Text(verbatim: parts.joined(separator: ", "))
  }

  /// Shift count, times, pay, workplace and excluded state for a day, empty when it has no shifts.
  private func shiftAccessibilityParts(
    shiftsOnDay: [ShiftWithComputations], earnings: CalendarEarningsData?
  ) -> [String] {
    guard !shiftsOnDay.isEmpty else { return [] }
    let sortedShifts = shiftsOnDay.sorted {
      CalendarGridHelper.timeToMinutes($0.startTime)
        < CalendarGridHelper.timeToMinutes($1.startTime)
    }
    var parts = [String(localized: .commonShiftCount(shiftsOnDay.count))]
    parts += sortedShifts.map {
      CalendarGridHelper.shiftTimesAccessibilityText(startTime: $0.startTime, endTime: $0.endTime)
    }
    if let earnings {
      parts.append(CalendarGridHelper.earningsAccessibilityText(earnings))
    }
    // Workplace colors carry no meaning for VoiceOver, so name the workplace in words.
    let jobNames = hasMultipleActiveJobs ? workplaceNames(for: sortedShifts) : []
    if !jobNames.isEmpty {
      parts.append(
        String(localized: .shiftsAccessibilityWorkplace(jobNames.joined(separator: ", "))))
    }
    if shiftsOnDay.contains(where: { excludedFromTotalIds.contains($0.id) }) {
      parts.append(String(localized: .shiftsExcludedFromTotal))
    }
    return parts
  }

  /// Distinct workplace names for a day's shifts, in shift order.
  private func workplaceNames(for shifts: [ShiftWithComputations]) -> [String] {
    var names: [String] = []
    for shift in shifts {
      guard let jobId = shift.shift.job_id ?? defaultJobId,
        let name = jobsById[jobId]?.name, !name.isEmpty, !names.contains(name)
      else { continue }
      names.append(name)
    }
    return names
  }

  // MARK: - Cell Styling

  /// Celebration green color for newly added shifts
  private static let celebrationColor = Color.tidexSuccess

  /// Purple/violet color for deep link highlight from widgets
  private static let deepLinkHighlightColor = Color.tidexPurple

  private static func highlightStyle(
    color: Color, marker: CalendarCellMarker
  ) -> CalendarCellStyle {
    CalendarCellStyle(
      backgroundColor: color.opacity(0.2),
      borderColor: color,
      borderWidth: 2.5,
      dayNumberColor: .tidexTextPrimary,
      showsTodayBadge: false,
      marker: marker
    )
  }

  private func cellStyle(
    isToday: Bool,
    isSelected: Bool,
    isNewlyAdded: Bool,
    isDeepLinkHighlighted: Bool,
    hasConflict: Bool
  ) -> CalendarCellStyle {
    // Priority order: deep link > newly added > selected/drag > conflict > today > default
    if isDeepLinkHighlighted {
      return Self.highlightStyle(color: Self.deepLinkHighlightColor, marker: .deepLink)
    }
    if isNewlyAdded {
      return Self.highlightStyle(color: Self.celebrationColor, marker: .newlyAdded)
    }
    if isSelected {
      let color: Color = hasConflict ? .tidexWarning : .tidexBlue
      return CalendarCellStyle(
        backgroundColor: isToday ? color.opacity(0.2) : .tidexSurfacePrimary,
        borderColor: color,
        borderWidth: 2,
        dayNumberColor: hasConflict ? .tidexWarning : .tidexTextPrimary,
        showsTodayBadge: isToday,
        marker: hasConflict ? .conflict : nil
      )
    }
    if hasConflict {
      return CalendarCellStyle(
        backgroundColor: Color.tidexWarning.opacity(0.15),
        borderColor: .clear,
        borderWidth: 0,
        dayNumberColor: .tidexTextPrimary,
        showsTodayBadge: false,
        marker: .conflict
      )
    }
    if isToday {
      return .today()
    }
    return .default
  }

  private func cellContent(
    for dayInfo: CalendarDayInfo,
    dayJobTimeColors: DayJobTimeColors?,
    shouldColorJobMetrics: Bool,
    earningsByDate: [String: CalendarEarningsData],
    hoursByDate: [String: HoursData]
  ) -> CalendarCellContent {
    guard let dateISO = dayInfo.dateISO else {
      return .empty
    }

    if isCopyMode, copyTargetDates.contains(dateISO) {
      if let earnings = copyPreviewEarnings[dateISO] {
        return .earningsBreakdown(
          earnings,
          color: copyPreviewConflictDates.contains(dateISO) ? .tidexWarning : .tidexBlueText,
          beforeTaxColor: .tidexTextMuted
        )
      }
      return .custom
    }

    let effectiveViewMode = showEarnings ? viewMode : .hours

    if effectiveViewMode == .money, let earnings = earningsByDate[dateISO] {
      if shouldColorJobMetrics, let dayJobTimeColors {
        return .earningsBreakdown(
          earnings,
          color: dayJobTimeColors.start,
          beforeTaxColor: dayJobTimeColors.start
        )
      }
      return .earningsBreakdown(earnings)
    }
    if effectiveViewMode == .hours, let hoursData = hoursByDate[dateISO] {
      if shouldColorJobMetrics, let dayJobTimeColors {
        return .hours(
          hoursData,
          color: dayJobTimeColors.start,
          secondaryColor: dayJobTimeColors.end
        )
      }
      return .hours(hoursData)
    }

    return .empty
  }

  private func resolvedJobColor(for shift: ShiftWithComputations) -> Color? {
    let effectiveJobId = shift.shift.job_id ?? defaultJobId
    guard
      let effectiveJobId,
      let job = jobsById[effectiveJobId],
      let uiColor = WorkplaceColor.hexToUIColor(job.color)
    else {
      return nil
    }
    return Color(uiColor: uiColor)
  }

  // MARK: - Gesture Handling

  private func handleTap(at location: CGPoint, geometry: GeometryProxy, days: [CalendarDayInfo]) {
    guard
      let dayISO = CalendarDragSelection.dateISO(
        at: location, gridSize: geometry.size, days: days)
    else {
      if isCopyMode || isMoveMode {
        onCancelCopyMove?()
      } else {
        onEmptyDayTapped?(nil)
      }
      return
    }

    activateDay(dayISO)
  }

  /// Runs the tap behavior for a day. Shared by the tap overlay and VoiceOver activation.
  private func activateDay(_ dayISO: String) {
    if isCopyMode {
      onCopyToDate?(dayISO)
      return
    }

    if isMoveMode {
      onMoveToDate?(dayISO)
      return
    }

    let shiftsOnDay = shiftsByDate[dayISO] ?? []
    let eventsOnDay = eventCoverageByDate[dayISO] ?? []

    if isSelectionModeEnabled {
      guard !shiftsOnDay.isEmpty else {
        return
      }
      onDayTapped?(dayISO, shiftsOnDay)
      return
    }

    if shiftsOnDay.isEmpty, eventsOnDay.isEmpty {
      onEmptyDayTapped?(dayISO)
    } else {
      onDayTapped?(dayISO, shiftsOnDay)
    }
  }

  private func handleDragSelect(
    _ state: UIGestureRecognizer.State, at location: CGPoint, geometry: GeometryProxy,
    days: [CalendarDayInfo]
  ) {
    guard !isCopyMode, !isMoveMode,
      let selection = CalendarDragSelection.update(
        &dragSelection, state: state,
        dateISO: CalendarDragSelection.dateISO(at: location, gridSize: geometry.size, days: days),
        days: days, current: selectedDates, isEligible: { shiftsByDate[$0]?.isEmpty == false })
    else { return }
    Haptics.play(.selection)
    onDragSelect?(selection)
    selectionTip.invalidate(reason: .actionPerformed)
  }

  // MARK: - Selection Tip

  private var showsSelectionTip: Bool {
    guard onDragSelect != nil, selectedDates.isEmpty, !isCopyMode, !isMoveMode else {
      return false
    }
    return CalendarGridHelper.daysInMonth(year: year, month: monthNumber).contains { day in
      !day.isOutsideMonth && day.dateISO.map { shiftsByDate[$0]?.isEmpty == false } == true
    }
  }

  private var selectionTipView: some View {
    TipView(selectionTip)
      .tipBackground(Color.tidexSurfaceSecondary)
      .tint(Color.tidexBlueText)
  }

  /// Fills the gap above the pinned bar only when the whole tip fits, so the grid and bar never move.
  private var pinnedSelectionTip: some View {
    ZStack(alignment: .top) {
      if showsSelectionTip {
        ViewThatFits(in: .vertical) {
          selectionTipView
            .padding(.vertical, Spacing.sm)
          Color.clear
        }
        .transition(.opacity)
      }
    }
    .padding(.horizontal, MonthPickerLayout.tabBarAlignedHorizontalPadding - Spacing.xs)
    .animation(
      MotionTokens.optionalAnimation(.subtle, reduceMotion: reduceMotion), value: showsSelectionTip)
  }

  private var showsShiftCard: Bool {
    shiftCard != nil && selectedDates.isEmpty && !isCopyMode && !isMoveMode
  }

  // MARK: - Action Bar

  /// Bars with text buttons stack vertically at accessibility text sizes so labels keep their width.
  private var actionBarLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.xxs))
      : AnyLayout(HStackLayout(spacing: Spacing.xxs))
  }

  private var actionBarShape: AnyShape {
    dynamicTypeSize.isAccessibilitySize
      ? AnyShape(RoundedRectangle(cornerRadius: CornerRadius.xxl, style: .continuous))
      : AnyShape(Capsule())
  }

  private var actionBarSlot: some View {
    CalendarControlStack(isPinned: pinsActionBarToBottom) {
      actionBar
    } hint: { isPinned in
      if isPinned {
        // The card fills the gap above the bar once the user has dismissed the tip.
        if isSelectionTipAvailable || !showsShiftCard {
          pinnedSelectionTip
        } else {
          shiftCard
        }
      } else if showsSelectionTip {
        selectionTipView.padding(.top, Spacing.sm)
      }
    }
  }

  @ViewBuilder
  private var actionBar: some View {
    HStack(spacing: 0) {
      if isCopyMode || isMoveMode {
        copyMoveBar
      } else if selectedDates.isEmpty {
        CalendarViewModeToggle(
          viewMode: $viewMode,
          currency: currency,
          showMoneyOption: showEarnings
        )
      } else if selectedDates.count == 1 {
        singleSelectionBar
      } else {
        multiSelectionBar
      }
    }
    .motionAnimation(.feedback, value: selectedDates.count, reduceMotion: reduceMotion)
    .motionAnimation(.feedback, value: confirmingDelete, reduceMotion: reduceMotion)
    .motionAnimation(.feedback, value: isCopyMode, reduceMotion: reduceMotion)
    .motionAnimation(.feedback, value: isMoveMode, reduceMotion: reduceMotion)
    .onAppear {
      toggleHaptic.prepare()
      warningHaptic.prepare()
    }
    .alert(
      singleDeleteConfirmTitle,
      isPresented: $showSingleSelectionDeleteConfirm
    ) {
      Button(String(localized: .commonCancel), role: .cancel) {
        // The cancel role dismisses the alert automatically.
      }
      Button(String(localized: .shiftsDeleteButton), role: .destructive) {
        warningHaptic.notificationOccurred(.warning)
        onConfirmDelete?()
      }
    } message: {
      Text(singleDeleteConfirmMessage)
    }
    .alert(multiDeleteConfirmTitle, isPresented: $showMultiSelectionDeleteConfirm) {
      Button(String(localized: .commonCancel), role: .cancel) {
        // The cancel role dismisses the alert automatically.
      }
      Button(String(localized: .shiftsDeleteButton), role: .destructive) {
        warningHaptic.notificationOccurred(.warning)
        onConfirmDelete?()
      }
    } message: {
      Text(multiDeleteConfirmMessage)
    }
  }

  @ViewBuilder
  private var copyMoveBar: some View {
    actionBarLayout {
      copyMoveStatus

      Button {
        toggleHaptic.impactOccurred()
        onCancelCopyMove?()
      } label: {
        Text(.commonCancel)
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexTextPrimary)
          .padding(.horizontal, Spacing.md)
          .frame(minHeight: 44)
          .background(
            Capsule().fill(.clear)
              .tidexGlass(shape: .capsule, interactive: !isCopying && !isMoving)
          )
      }
      .buttonStyle(.plain)
      .disabled(isCopying || isMoving)

      if isCopyMode {
        finishCopyButton
      }
    }
    .padding(Spacing.xxs)
    .background(actionBarShape.fill(Color.tidexSurfaceSecondary))
  }

  private var copyMoveStatus: some View {
    let isWorking = isCopying || isMoving
    let tint: Color = isCopyMode ? .tidexBlueText : .tidexWarning
    let instruction: LocalizedStringResource =
      isCopyMode ? .shiftsChooseDates : .shiftsSelectMoveTarget
    let progress: LocalizedStringResource = isCopyMode ? .shiftsCopying : .shiftsMoving
    return HStack(spacing: Spacing.xs) {
      Image(systemName: isCopyMode ? "doc.on.doc" : "arrow.up.and.down.and.arrow.left.and.right")
        .font(.tidexLabel)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .foregroundStyle(tint)
        .frame(minWidth: 24, minHeight: 24)
        .tidexBusyLabel(isWorking, tint: tint)
        .accessibilityHidden(true)

      Text(isWorking ? progress : instruction)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
    }
    .padding(.leading, Spacing.xs)
    .frame(maxWidth: .infinity, minHeight: 44)
  }

  private var finishCopyButton: some View {
    Button {
      toggleHaptic.impactOccurred()
      onFinishCopy?()
    } label: {
      Text(.commonCopy)
        .font(.tidexLabelStrong)
        .foregroundStyle(copyTargetDates.isEmpty ? Color.tidexTextMuted : Color.tidexTextOnBrand)
        .padding(.horizontal, Spacing.md)
        .frame(minHeight: 44)
        .background(
          Capsule()
            .fill(copyTargetDates.isEmpty ? Color.clear : Color.tidexBrandPrimary)
            .tidexGlass(shape: .capsule, interactive: !isCopying && !copyTargetDates.isEmpty)
        )
    }
    .buttonStyle(.plain)
    .disabled(isCopying || copyTargetDates.isEmpty)
  }

  @ViewBuilder
  private var singleSelectionBar: some View {
    HStack(spacing: Spacing.xxs) {
      singleSelectionButton(
        systemImage: "pencil",
        label: .shiftsActionsEdit,
        tint: .tidexTextPrimary
      ) {
        onEdit?()
      }

      singleSelectionButton(
        systemImage: "doc.on.doc",
        label: .commonCopy,
        tint: .tidexBlueText
      ) {
        onCopy?()
      }

      singleSelectionMoveButton

      singleSelectionButton(
        systemImage: "info.circle",
        label: .shiftsDetails,
        tint: .tidexTextMuted
      ) {
        onDetails?()
      }

      singleSelectionDeleteButton
    }
    .padding(Spacing.xxs)
    .background(actionBarShape.fill(Color.tidexSurfaceSecondary))
  }

  /// A recurring occurrence cannot be moved, so a day with only those offers no Move.
  @ViewBuilder
  private var singleSelectionMoveButton: some View {
    if shifts.contains(where: { selectedDates.contains($0.shiftDate) && !$0.isVirtual }) {
      singleSelectionButton(
        systemImage: "arrow.up.and.down.and.arrow.left.and.right",
        label: .shiftsMove,
        tint: .tidexWarning
      ) {
        onMove?()
      }
    }
  }

  private var deleteIcon: some View {
    Image(systemName: "trash")
      .font(.tidexLabel)
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .frame(minWidth: 24, minHeight: 24)
      .tidexBusyLabel(isDeleting, tint: .tidexError)
      .accessibilityHidden(true)
  }

  private var singleSelectionDeleteButton: some View {
    Button {
      toggleHaptic.impactOccurred()
      showSingleSelectionDeleteConfirm = true
    } label: {
      deleteIcon
        .foregroundStyle(Color.tidexError)
        .frame(maxWidth: .infinity)
        .frame(minHeight: 44)
        .background(
          Capsule().fill(.clear)
            .tidexGlass(shape: .capsule, tint: .tidexError.opacity(0.15), interactive: !isDeleting)
        )
    }
    .buttonStyle(.plain)
    .disabled(isDeleting)
    .accessibilityLabel(Text(.shiftsActionsDelete))
    .accessibilityValue(isDeleting ? Text(.commonLoading) : Text(verbatim: ""))
  }

  private func singleSelectionButton(
    systemImage: String,
    label: LocalizedStringResource,
    tint: Color,
    action: @escaping () -> Void
  ) -> some View {
    Button {
      toggleHaptic.impactOccurred()
      action()
    } label: {
      Image(systemName: systemImage)
        .font(.tidexLabel)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .foregroundStyle(tint)
        .frame(maxWidth: .infinity)
        .frame(minHeight: 44)
        .background(
          Capsule().fill(.clear)
            .tidexGlass(shape: .capsule, interactive: true)
        )
    }
    .buttonStyle(.plain)
    .accessibilityLabel(Text(label))
  }

  @ViewBuilder
  private var multiSelectionBar: some View {
    actionBarLayout {
      Button {
        toggleHaptic.impactOccurred()
        showMultiSelectionDeleteConfirm = true
      } label: {
        HStack(spacing: Spacing.xxxs) {
          deleteIcon
          Text(.shiftsActionsDelete)
            .font(.tidexLabelStrong)
        }
        .foregroundStyle(Color.tidexError)
        .frame(maxWidth: .infinity)
        .frame(minHeight: 44)
        .background(
          Capsule().fill(.clear)
            .tidexGlass(shape: .capsule, tint: .tidexError.opacity(0.15), interactive: !isDeleting)
        )
      }
      .buttonStyle(.plain)
      .disabled(isDeleting)
      .accessibilityValue(isDeleting ? Text(.commonLoading) : Text(verbatim: ""))

      clearSelectionButton
    }
    .padding(Spacing.xxs)
    .background(actionBarShape.fill(Color.tidexSurfaceSecondary))
  }

  private var clearSelectionButton: some View {
    Button {
      toggleHaptic.impactOccurred()
      onClearSelection?()
    } label: {
      HStack(spacing: Spacing.xxxs) {
        Image(systemName: "xmark")
          .font(.tidexLabel)
          .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
          .accessibilityHidden(true)
        Text(.commonCancel)
          .font(.tidexLabelStrong)
      }
      .foregroundStyle(Color.tidexTextPrimary)
      .frame(maxWidth: .infinity)
      .frame(minHeight: 44)
      .background(
        Capsule().fill(.clear)
          .tidexGlass(shape: .capsule, interactive: !isDeleting)
      )
    }
    .buttonStyle(.plain)
    .disabled(isDeleting)
  }

  @ViewBuilder
  private var deleteButton: some View {
    Button {
      if confirmingDelete {
        warningHaptic.notificationOccurred(.warning)
        onConfirmDelete?()
      } else {
        toggleHaptic.impactOccurred()
        onDelete?()
      }
    } label: {
      HStack(spacing: Spacing.xxxs) {
        if isDeleting {
          ProgressView()
            .progressViewStyle(
              CircularProgressViewStyle(tint: confirmingDelete ? .tidexTextOnBrand : .tidexError)
            )
            .scaleEffect(0.7)
        } else {
          Image(systemName: "trash")
            .font(.tidexLabel)
        }

        if confirmingDelete {
          Text(.shiftsConfirm)
            .font(.tidexLabelStrong)
        }
      }
      .foregroundStyle(confirmingDelete ? Color.tidexTextOnBrand : Color.tidexError)
      .frame(minWidth: confirmingDelete ? nil : 44, minHeight: 44)
      .frame(maxWidth: confirmingDelete ? .infinity : nil)
      .padding(.horizontal, confirmingDelete ? 16 : 0)
      .background(
        Capsule().fill(confirmingDelete ? Color.tidexError : Color.tidexError.opacity(0.1))
      )
    }
    .buttonStyle(.plain)
    .disabled(isDeleting)
    .accessibilityLabel(Text(.commonDelete))
  }

  @ViewBuilder
  private var cancelButton: some View {
    Button {
      toggleHaptic.impactOccurred()
      onCancelDelete?()
    } label: {
      HStack(spacing: Spacing.xxxs) {
        Image(systemName: "xmark")
          .font(.tidexLabel)
        Text(.commonCancel)
          .font(.tidexLabelStrong)
      }
      .foregroundStyle(Color.tidexTextOnBrand)
      .frame(maxWidth: .infinity)
      .frame(minHeight: 44)
      .background(Capsule().fill(Color.tidexBrandPrimary))
    }
    .buttonStyle(.plain)
  }
}

// MARK: - Day Accessibility

/// Makes a day cell one VoiceOver and Voice Control button with its selection state and actions.
struct CalendarDayAccessibilityModifier: ViewModifier {
  let label: Text
  let isSelected: Bool
  let isHidden: Bool
  let onActivate: () -> Void
  let onToggleSelection: (() -> Void)?

  @ViewBuilder
  func body(content: Content) -> some View {
    // A trailing .accessibilityHidden doesn't remove an element that has actions, so hidden
    // cells never become an element at all.
    if isHidden {
      content.accessibilityHidden(true)
    } else {
      content
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction(.default, onActivate)
        .accessibilityActions {
          if let onToggleSelection {
            Button(action: onToggleSelection) {
              Text(.shiftsAccessibilityToggleSelection)
            }
          }
        }
    }
  }
}

// MARK: - Preview

#Preview {
  struct PreviewWrapper: View {
    @State private var selectedDates: Set<String> = []

    var body: some View {
      ScrollView {
        ShiftsCalendarView(
          shifts: [],
          month: Date(),
          year: 2_025,
          monthNumber: 1,
          currency: "kr",
          showEarnings: true,
          jobs: [],
          selectedDates: $selectedDates,
          confirmingDelete: false,
          isDeleting: false,
          selectedEarnings: nil,
          selectedCurrencyAggregate: nil,
          selectedHasTaxEnabled: false,
          isCopyMode: false,
          isMoveMode: false,
          isCopying: false,
          isMoving: false,
          newlyAddedDates: []
        )
        .padding()
      }
      .background(Color.tidexBackground)
    }
  }

  return PreviewWrapper()
}  // swiftlint:disable:this file_length
