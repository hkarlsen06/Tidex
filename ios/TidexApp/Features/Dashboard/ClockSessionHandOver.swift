import Foundation

extension ClockSessionRules {
  /// The end to store for a saved shift that ends at `date`. An end equal to the start reads as a
  /// 24-hour shift, so a shift cannot end in its first minute, nor at a time the clock change
  /// would pay on another day.
  internal static func endNowTime(from date: Date, start: String, shiftDate: String) -> String? {
    let timeLength: Int = 5
    let end: String = endTimeString(from: date, start: start)
    guard end != String(start.prefix(timeLength)),
      paidEndDay(shiftDate: shiftDate, startTime: start, endTime: end) == date.toISODateString()
    else {
      return nil
    }
    return end
  }

  /// The day pay reads a stored shift as ending on. A shift stores wall times, and pay reads an
  /// end not after the start as the next day. Across a clock change the wall times can name
  /// another day than the real one: from the first 02:45 to the second 02:15 is 30 minutes, but
  /// a row 02:45-02:15 pays 23.5 hours.
  private static func paidEndDay(shiftDate: String, startTime: String, endTime: String) -> String? {
    let timeLength: Int = 5
    return Date.shiftEndDate(
      shiftDate: shiftDate, startTime: String(startTime.prefix(timeLength)),
      endTime: String(endTime.prefix(timeLength))
    )?
    .toISODateString()
  }

  /// Throws when pay would read a clocked shift from `start` to `end` as ending on another day
  /// than it did.
  internal static func checkClockChange(start: Date, end: Date) throws {
    let startTime: String = timeString(from: start)
    let endDay: String = end.toISODateString()
    guard
      let paidDay = paidEndDay(
        shiftDate: start.toISODateString(), startTime: startTime,
        endTime: endTimeString(from: end, start: startTime)),
      paidDay != endDay
    else {
      return
    }
    // Paid a day late, the stored end is not after the start. Paid a day early, the stored times
    // span 24 hours or more.
    throw paidDay > endDay
      ? DashboardViewModel.ClockError.invalidRange
      : DashboardViewModel.ClockError.maxDurationExceeded
  }

  /// What a clock session does once a saved shift is running.
  internal enum HandOver: Equatable {
    /// The shift began first, on the session's job, and already holds the session's time.
    case clear
    /// The session runs on: it began inside a shift for another job, which can't hold its time.
    case keep
    /// The shift's start moves back to the session's.
    case backfill(start: String)
    /// The session's time before the shift is saved as its own shift on the session's job.
    case saveBefore(shiftDate: String, startTime: String, endTime: String)
  }

  /// A shift on the session's job that began later the same day takes the session's start. When
  /// it can't, as for a session on another job, one from the day before, or one that would put an
  /// overnight shift's end on its start's day, the time before the shift is saved apart, so no
  /// clocked time is lost or moved to another job. `ongoingJobId` is the shift's job, the default
  /// job for a row without one.
  internal static func handOver(
    session: TemporaryClockSession, ongoing: ShiftRow, ongoingJobId: String?
  ) -> HandOver {
    let timeLength: Int = 5
    let ongoingStart: String = String(ongoing.start_time.prefix(timeLength))
    let ongoingEnd: String = String(ongoing.end_time.prefix(timeLength))
    guard let shiftStart = Date.fromDateAndTime(ongoing.shift_date, time: ongoingStart) else {
      return .keep
    }
    let sessionStart: Date = minuteAligned(session.startedAt)
    let sameJob: Bool =
      session.jobId == nil || ongoingJobId == nil || session.jobId == ongoingJobId
    guard sessionStart < shiftStart else {
      return sameJob ? .clear : .keep
    }
    let start: String = timeString(from: sessionStart)
    let sessionDate: String = sessionStart.toISODateString()
    if sameJob, sessionDate == ongoing.shift_date,
      let end = Date.shiftEndDate(
        shiftDate: ongoing.shift_date, startTime: ongoingStart, endTime: ongoingEnd),
      Date.shiftEndDate(shiftDate: ongoing.shift_date, startTime: start, endTime: ongoingEnd) == end
    {
      return .backfill(start: start)
    }
    return .saveBefore(
      shiftDate: sessionDate, startTime: start,
      endTime: endTimeString(from: shiftStart, start: start))
  }

  /// The saved shift running at `date` that a session hands over to: one on the session's job
  /// first, so a shift on another job that began earlier can't hide it, else the earliest one.
  internal static func handOverTarget(
    in shifts: [ShiftRow], session: TemporaryClockSession, defaultJobId: String?, at date: Date
  ) -> ShiftRow? {
    let ongoing: [ShiftRow] =
      shifts
      .filter { isShiftOngoing($0, at: date) }
      .sorted { lhs, rhs in
        if lhs.shift_date == rhs.shift_date {
          return lhs.start_time < rhs.start_time
        }
        return lhs.shift_date < rhs.shift_date
      }
    guard let sessionJobId = session.jobId else {
      return ongoing.first
    }
    return ongoing.first { ($0.job_id ?? defaultJobId) == sessionJobId } ?? ongoing.first
  }
}
