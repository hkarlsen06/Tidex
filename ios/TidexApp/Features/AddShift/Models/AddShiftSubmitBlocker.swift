internal enum AddShiftSubmitBlocker: Hashable {
  case eventCrossesMidnight
  case invalidEventDateRange
  case missingEventNote
  case missingTimes
  case noAvailableJob
  case noEventDate
  case noRecurringDays
  case noSelectedJob
  case noSingleDates
}
