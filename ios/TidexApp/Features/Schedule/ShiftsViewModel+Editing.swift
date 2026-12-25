import Foundation

extension ShiftsViewModel {

  // MARK: - Recurring Shift Editing

  func updateRecurringShift(_ editResult: RecurringShiftEditResult) async throws {
    // Prevent duplicate taps
    guard !isUpdatingRecurring else {
      return
    }

    isUpdatingRecurring = true
    kScheduleLogger.info("📝 Updating recurring shift \(editResult.recurringId)")

    do {
      _ = try await recurringShiftsRepository.updateRecurringShift(
        id: editResult.recurringId,
        startTime: editResult.startTime,
        endTime: editResult.endTime,
        repeatIntervalWeeks: editResult.repeatIntervalWeeks,
        selectedDays: editResult.selectedDays,
        endCondition: .changed(editResult.endCondition),
        restoredDates: editResult.restoredDates
      )

      kScheduleLogger.info("✅ Updated recurring shift \(editResult.recurringId)")

      // Reload to show the changes
      await reloadFromLocal()

      notifyShiftsDidChange(context: .fullReload)

    } catch {
      kScheduleLogger.error("❌ Failed to update recurring shift: \(error.localizedDescription)")
      isUpdatingRecurring = false
      throw error
    }

    isUpdatingRecurring = false
  }

  func stopRecurringShiftAfterDate(recurringId: String, occurrenceDate: String) async throws {
    guard !isUpdatingRecurring else { throw ShiftSaveError.alreadyInProgress }

    isUpdatingRecurring = true
    defer { isUpdatingRecurring = false }
    kScheduleLogger.info("📝 Ending recurring shift \(recurringId) after \(occurrenceDate)")

    do {
      _ = try await recurringShiftsRepository.updateRecurringShift(
        id: recurringId,
        endCondition: .changed(.endDate(date: occurrenceDate))
      )

      await reloadFromLocal()
      notifyShiftsDidChange(context: .fullReload)
    } catch {
      kScheduleLogger.error("❌ Failed to end recurring shift: \(error.localizedDescription)")
      throw error
    }
  }

  func deleteRecurringShift(_ recurringId: String) async throws {
    // Prevent duplicate taps
    guard !isDeletingRecurring else {
      return
    }

    isDeletingRecurring = true
    kScheduleLogger.info("🗑️ Deleting recurring shift \(recurringId)")

    do {
      try await recurringShiftsRepository.deleteRecurringShift(id: recurringId)

      kScheduleLogger.info("✅ Deleted recurring shift \(recurringId)")

      await reloadFromLocal()

      notifyShiftsDidChange(context: .fullReload)

    } catch {
      kScheduleLogger.error("❌ Failed to delete recurring shift: \(error.localizedDescription)")
      isDeletingRecurring = false
      throw error
    }

    isDeletingRecurring = false
  }

  func getRecurringShift(id: String) -> RecurringShiftRow? {
    recurringShiftsRepository.getRecurringShift(id: id)
  }

  func getDisplayedShift(id: String) -> ShiftWithComputations? {
    shifts.first(where: { $0.id == id })
  }

  // MARK: - Event Editing

  func updateEvent(_ editResult: EventEditResult) async throws {
    guard !isUpdatingEvent else { return }

    isUpdatingEvent = true
    defer { isUpdatingEvent = false }

    do {
      let changed = try await shiftEditing.updateEvent(
        editResult, current: events.first(where: { $0.id == editResult.eventId }))
      await reloadFromLocal()
      notifyShiftsDidChange(context: changed)
    } catch {
      kScheduleLogger.error("❌ Failed to update event: \(error.localizedDescription)")
      throw error
    }
  }

  func deleteEvent(_ event: EventRow) async throws {
    guard !isDeletingEvent else {
      return
    }

    isDeletingEvent = true
    defer { isDeletingEvent = false }

    kScheduleLogger.info("🗑️ Deleting event \(event.id)")

    try await eventsRepository.deleteEvent(id: event.id)
    await reloadFromLocal()
    notifyShiftsDidChange(
      context: .affecting(
        isoDateRangeStart: event.start_date,
        end: event.end_date
      ))
  }

  // MARK: - Shift Editing

  /// Update a shift with new date/time values
  /// - Parameter editResult: The result from the shift edit form
  func updateShift(_ editResult: ShiftEditResult) async throws {
    // Prevent duplicate taps
    guard !isUpdatingShift else { throw ShiftSaveError.alreadyInProgress }

    isUpdatingShift = true
    defer { isUpdatingShift = false }

    do {
      let changed = try await shiftEditing.updateShift(
        editResult,
        current: shifts.first(where: { $0.id == editResult.shiftId })?.shift,
        userId: cachedUserId ?? AppCoordinator.shared.getCurrentUserId())
      await reloadFromLocal()
      notifyShiftsDidChange(context: changed)
    } catch {
      kScheduleLogger.error("❌ Failed to update shift: \(error.localizedDescription)")
      throw error
    }
  }

  func updateShiftPause(_ editResult: ShiftPauseEditResult) async throws {
    guard !isUpdatingShift else { return }

    isUpdatingShift = true
    defer { isUpdatingShift = false }

    var current: ShiftRow?
    if case .standalone(let shiftId) = editResult.target {
      current = shifts.first(where: { $0.id == shiftId })?.shift
    }

    do {
      let changed = try await shiftEditing.updatePause(editResult, current: current)
      await reloadFromLocal()
      notifyShiftsDidChange(context: changed)
    } catch {
      kScheduleLogger.error("❌ Failed to update shift pause windows: \(error.localizedDescription)")
      throw error
    }
  }

  private var shiftEditing: ShiftEditing {
    ShiftEditing(
      shiftsRepository: shiftsRepository, recurringShiftsRepository: recurringShiftsRepository,
      eventsRepository: eventsRepository)
  }

  /// Commits the month, its shifts and its events in one step, so the screen never mixes months.
  func applyCommittedMonthSnapshot(
    shifts computedShifts: [ShiftWithComputations],
    events displayEvents: [EventRow],
    year: Int,
    month: Int
  ) {
    let visibleRange = Date.visibleCalendarRange(year: year, month: month)
    let currentMonth = Date.currentYearMonth()
    let nextUpcomingShift =
      currentMonth.year == year && currentMonth.month == month
      ? findNextUpcomingShift(in: computedShifts)
      : nil

    updateConflictDetection(for: computedShifts)
    self.shifts = computedShifts
    self.events = displayEvents
    self.eventCoverageByDate = Self.buildEventCoverageByDate(
      events: displayEvents,
      visibleRange: visibleRange
    )
    self.calendarPresentation = ShiftsCalendarPresentation.build(
      shifts: computedShifts,
      year: year,
      month: month,
      jobs: activeJobs,
      currency: currency,
      excludedFromTotalIds: excludedFromTotalIds
    )
    self.committedYear = year
    self.committedMonth = month
    self.nextUpcomingShift = nextUpcomingShift
    if !selectedDates.isEmpty {
      updateSelectionSummary()
    }
  }

  func notifyShiftsDidChange(context: ShiftChangeContext = .fullReload) {
    NotificationCenter.default.postShiftsDidChange(object: self, context: context)
  }

  @discardableResult
  func applyCachedDisplayedMonthIfValid(year: Int, month: Int) -> Bool {
    let displayKey = "\(year)-\(month)"

    guard var displayCache = monthCache[displayKey], displayCache.isValid else {
      return false
    }

    kScheduleLogger.info("📦 Using cached computed data for \(displayKey)")

    // ATOMIC UPDATE: Set shifts and committed state together
    // This ensures the calendar structure and event data update in the same render pass.
    applyCommittedMonthSnapshot(
      shifts: displayCache.shifts,
      events: displayCache.events,
      year: year,
      month: month
    )

    // Update last accessed time for LRU tracking
    displayCache.lastAccessed = Date()
    monthCache[displayKey] = displayCache

    return true
  }

  func loadShiftsForDisplayedMonthNonBlocking() {
    guard isActiveTabVisible else {
      displayedMonthLoadPending = true
      kScheduleLogger.info("⏸️ Deferring schedule month load while Schedule tab is hidden")
      return
    }

    let targetYear = displayYear
    let targetMonth = displayMonth
    let displayKey = "\(targetYear)-\(targetMonth)"

    // Check if we have valid computed cache for displayed month
    if applyCachedDisplayedMonthIfValid(year: targetYear, month: targetMonth) {
      // Still prefetch neighbors in background
      prefetchNeighboringMonths()
      return
    }

    // Cache miss - fetch from local in background
    // DON'T clear shifts array or update committed state - keep showing previous month until new data is ready
    // This prevents the "flash of empty state" during local SQLite reads
    kScheduleLogger.info("🔄 Cache miss for \(displayKey), fetching from local...")
    self.isLoading = true

    // Cancel any previous navigation task
    activeNavigationTask?.cancel()

    // Start background fetch
    activeNavigationTask = Task { [weak self] in
      guard let self else {
        return
      }

      // Check if this task is still relevant
      guard !Task.isCancelled,
        displayYear == targetYear,
        displayMonth == targetMonth
      else {
        kScheduleLogger.info("⏭️ Skipping stale fetch for \(displayKey)")
        return
      }

      await loadShiftsForDisplayedMonth(year: targetYear, month: targetMonth)

      // Check again after fetch
      guard !Task.isCancelled,
        displayYear == targetYear,
        displayMonth == targetMonth
      else {
        kScheduleLogger.info("⏭️ Skipping prefetch - user navigated during fetch")
        return
      }

      // Prefetch neighbors after successful load
      prefetchNeighboringMonths()
    }
  }
}
