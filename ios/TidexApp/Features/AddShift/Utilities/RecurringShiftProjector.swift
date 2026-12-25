import Foundation

/// Projects future dates for a recurring shift pattern
/// Companion to RecurringShiftGenerator for use in the Add Shift form
struct RecurringShiftProjector {

  // MARK: - Public API

  /// Generate projected dates for a recurring pattern
  /// - Parameters:
  ///   - selectedDays: Map of weekday ("0"-"6") to anchor ISO date
  ///   - repeatInterval: Repeat interval (0 = weekly, 1 = biweekly, etc.)
  ///   - endCondition: When the pattern should end
  /// - Returns: Sorted array of ISO date strings
  static func generateDates(
    selectedDays: [String: String],
    repeatInterval: Int,
    endCondition: EndCondition?
  ) -> [String] {
    guard !selectedDays.isEmpty else { return [] }
    guard repeatInterval >= 0 else { return [] }

    let calendar = Calendar.gregorianCurrent
    var dates: [String] = []

    let anchors = selectedDays.values.sorted()
    guard let earliestAnchor = anchors.first,
      let earliestDate = Date.fromISODateString(earliestAnchor)
    else {
      return []
    }

    let endDate = patternEndDate(endCondition, from: earliestDate, openEndedYears: 2)

    for (_, anchorISO) in selectedDays {
      guard let anchorDate = Date.fromISODateString(anchorISO) else { continue }

      let intervalWeeks = repeatInterval + 1  // 0 = weekly (every 1 week), 1 = biweekly (every 2 weeks)
      var currentDate = anchorDate

      while currentDate <= endDate {
        dates.append(currentDate.toISODateString())

        guard
          let nextDate = calendar.date(byAdding: .day, value: 7 * intervalWeeks, to: currentDate)
        else {
          break
        }
        currentDate = nextDate
      }
    }

    return Array(Set(dates)).sorted()
  }

  /// Generate projected dates for calendar display (limited to visible month + buffer)
  /// This is optimized for UI responsiveness - only generates dates needed for display
  /// - Parameters:
  ///   - selectedDays: Map of weekday ("0"-"6") to anchor ISO date
  ///   - repeatInterval: Repeat interval (0 = weekly, 1 = biweekly, etc.)
  ///   - displayMonth: The month currently being displayed
  ///   - endCondition: When the pattern should end (used to cap the projection)
  /// - Returns: Sorted array of ISO date strings for the visible month range
  static func generateDatesForCalendarDisplay(
    selectedDays: [String: String],
    repeatInterval: Int,
    displayMonth: Date,
    endCondition: EndCondition?
  ) -> [String] {
    guard !selectedDays.isEmpty else { return [] }
    guard repeatInterval >= 0 else { return [] }

    let calendar = Calendar.gregorianCurrent
    var dates: [String] = []

    // Get the display month range (with some buffer for edge cases)
    let components = calendar.dateComponents([.year, .month], from: displayMonth)
    guard let monthStart = calendar.date(from: components),
      let monthEnd = calendar.date(byAdding: .month, value: 1, to: monthStart)
    else {
      return []
    }

    // Find the earliest anchor to determine the pattern's actual start
    let anchors = selectedDays.values.sorted()
    guard let earliestAnchor = anchors.first,
      let earliestDate = Date.fromISODateString(earliestAnchor)
    else {
      return []
    }

    let patternEndDate = patternEndDate(endCondition, from: earliestDate, openEndedYears: 10)

    // Generate dates for each anchor, but only within the display month
    for (_, anchorISO) in selectedDays {
      guard let anchorDate = Date.fromISODateString(anchorISO) else { continue }

      let intervalWeeks = repeatInterval + 1
      let intervalDays = 7 * intervalWeeks

      // Find the first occurrence in or before the display month
      var currentDate = anchorDate

      // If anchor is after display month, skip this anchor
      if currentDate >= monthEnd {
        continue
      }

      // If anchor is before display month, fast-forward to display month
      if currentDate < monthStart {
        let daysBetween =
          calendar.dateComponents([.day], from: currentDate, to: monthStart).day ?? 0
        let intervalsToSkip = daysBetween / intervalDays
        if let fastForwarded = calendar.date(
          byAdding: .day, value: intervalsToSkip * intervalDays, to: currentDate)
        {
          currentDate = fastForwarded
        }
      }

      while currentDate < monthEnd, currentDate <= patternEndDate {
        if currentDate >= monthStart {
          dates.append(currentDate.toISODateString())
        }

        guard let nextDate = calendar.date(byAdding: .day, value: intervalDays, to: currentDate)
        else {
          break
        }
        currentDate = nextDate
      }
    }

    return Array(Set(dates)).sorted()
  }

  /// The last day a pattern can reach. A pattern without an end stops after `openEndedYears`.
  private static func patternEndDate(
    _ endCondition: EndCondition?, from start: Date, openEndedYears: Int
  ) -> Date {
    let calendar = Calendar.gregorianCurrent
    let end: Date?
    switch endCondition {
    case .none: end = calendar.date(byAdding: .year, value: openEndedYears, to: start)
    case .months(let value): end = calendar.date(byAdding: .month, value: value, to: start)
    case .years(let value): end = calendar.date(byAdding: .year, value: value, to: start)
    case .endDate(let dateString): end = Date.fromISODateString(dateString)
    }
    return end ?? start
  }
}
