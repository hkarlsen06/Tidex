import AppIntents
import Combine
import Foundation
import Observation
import SwiftUI
import os.log

extension AddShiftViewModel {

  // MARK: - Recurring Shift Actions

  /// Toggle anchor date for a weekday
  func toggleAnchorDate(_ dateISO: String) {
    let updatedSelectedDays = RecurringAnchorSelection.toggledSelectedDays(
      selectedDays,
      dateISO: dateISO,
      requiresAtLeastOneAnchor: false
    )

    selectedDays = updatedSelectedDays

    // Update projected dates for the new anchor configuration
    updateProjectedRecurringDates()

    // Haptic feedback
    let generator = UIImpactFeedbackGenerator(style: .light)
    generator.impactOccurred()
  }

  /// Remove anchor for a specific weekday
  func removeAnchor(weekday: String) {
    selectedDays.removeValue(forKey: weekday)

    // Update projected dates
    updateProjectedRecurringDates()

    // Haptic feedback
    let generator = UIImpactFeedbackGenerator(style: .light)
    generator.impactOccurred()
  }

  /// Clear all anchors
  func clearAnchors() {
    selectedDays.removeAll()
    cachedPreviewEarnings.removeAll()
    cachedProjectedRecurringDates.removeAll()
    cachedConflictDatesForCalendar.removeAll()
  }

  /// Show the preview sheet - computes projected dates once
  func showPreview() {
    guard canSubmitRecurring else {
      return
    }

    if let job = jobRequiringPaySetupForCurrentSelection() {
      paySetupRequest = AddShiftPaySetupRequest(job: job, action: .showRecurringPreview)
      return
    }

    // Compute projected dates once when showing preview
    cachedProjectedDates = RecurringShiftProjector.generateDates(
      selectedDays: selectedDays,
      repeatInterval: repeatInterval,
      endCondition: endCondition
    )

    // Compute conflicts once, against the saved shifts of every month the pattern reaches
    cachedConflictDates = ShiftConflictDetector.detectConflicts(
      dates: cachedProjectedDates,
      startTime: startTimeString,
      endTime: endTimeString,
      existingShifts: savedShifts(around: cachedProjectedDates),
      existingRecurringShifts: cachedRecurringShifts
    )

    showPreviewSheet = true
  }

  /// Saved shifts from the day before the first date, for overnight shifts, to the day after the last.
  private func savedShifts(around dates: [String]) -> [ShiftRow] {
    let calendar = Calendar.gregorianCurrent
    guard let userId = AppCoordinator.shared.getCurrentUserId(),
      let first = dates.min().flatMap({ Date.fromISODateString($0) }),
      let last = dates.max().flatMap({ Date.fromISODateString($0) }),
      let start = calendar.date(byAdding: .day, value: -1, to: first),
      let end = calendar.date(byAdding: .day, value: 1, to: last)
    else { return cachedNearbyShifts }
    return shiftsRepository.getShifts(for: userId, startDate: start, endDate: end)
  }

  /// Submit recurring shift
  func submitRecurringShift() async {
    guard canSubmitRecurring, !isLoading else {
      return
    }

    if let job = jobRequiringPaySetupForCurrentSelection() {
      paySetupRequest = AddShiftPaySetupRequest(job: job, action: .submitRecurring)
      return
    }

    guard let userId = resolveSubmitUserId() else {
      return
    }

    isLoading = true
    error = nil
    let isFirstShift = CelebrationManager.shared.isFirstShiftSave(for: userId)

    do {
      // Use cached conflicts from preview
      let conflicts = cachedConflictDates

      _ = try await recurringRepository.createRecurringShift(
        userId: userId,
        jobId: effectiveSelectedJobId,
        startTime: startTimeString,
        endTime: endTimeString,
        repeatIntervalWeeks: repeatInterval,
        selectedDays: selectedDays,
        endCondition: endCondition,
        exclusions: Array(conflicts),
        dateSpecificSupplements: nil
      )

      finishRecurringSubmission(conflicts: conflicts, userId: userId, isFirstShift: isFirstShift)
    } catch {
      addShiftViewModelLogger.error(
        "Failed to create recurring shift: \(error.localizedDescription)")
      self.error = ErrorTranslations.translate(error)
      Haptics.play(.error)
    }

    isLoading = false
  }

  private func finishRecurringSubmission(
    conflicts: Set<String>, userId: String, isFirstShift: Bool
  ) {
    addShiftViewModelLogger.info(
      "Created recurring shift with \(self.cachedProjectedDates.count) projected dates, \(conflicts.count) exclusions"
    )

    // Get non-excluded dates for celebration (the ones actually created)
    let createdDates = Set(cachedProjectedDates).subtracting(conflicts)

    // Highlight the created dates in the Shifts tab
    CelebrationManager.shared.celebrate(dates: createdDates)
    if isFirstShift {
      CelebrationManager.shared.celebrateFirstShift()
    }

    refreshDistinctShiftTimePairCount(for: userId)

    // The preview sheet keeps its values while it slides away.
    clearDraft()

    // Dismiss preview sheet
    showPreviewSheet = false

    // Success haptic
    Haptics.playShiftCreationSuccess()
    AccessibilityNotification.Announcement(String(localized: .shiftsAccessibilitySaved)).post()

    // Notify that shifts changed (for dashboard refresh)
    NotificationCenter.default.postShiftsDidChange(context: .fullReload)

    // Notify completion
    onShiftsCreated?()
    requestShiftReminderPermission(for: userId, afterFirstShift: isFirstShift)
  }
}
