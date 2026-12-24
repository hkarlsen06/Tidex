import Foundation

extension ClockSessionRules {
  /// The end to store for a saved shift that ends at `date`. An end equal to the start reads as a
  /// 24-hour shift, so a shift cannot end in its first minute.
  internal static func endNowTime(from date: Date, start: String) -> String? {
    let timeLength: Int = 5
    let end: String = endTimeString(from: date, start: start)
    return end == String(start.prefix(timeLength)) ? nil : end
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
