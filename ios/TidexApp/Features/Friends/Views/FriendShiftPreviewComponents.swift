import SwiftUI

enum FriendCardMessagePreviewTimestampFormatter {
  static func relativeTimestamp(
    messageDate: Date,
    referenceDate: Date,
    nowText: String = String(localized: .commonNow)
  ) -> String {
    let elapsed = referenceDate.timeIntervalSince(messageDate)
    guard elapsed >= 60 else {
      return nowText
    }

    let unit = largestNonZeroUnit(from: messageDate, to: referenceDate)
    let formatter = DateComponentsFormatter()
    formatter.allowedUnits = [unit]
    formatter.unitsStyle = unit == .month ? .short : .abbreviated
    formatter.maximumUnitCount = 1
    formatter.zeroFormattingBehavior = .dropAll

    guard let timestamp = formatter.string(from: elapsed) else {
      return "1m"
    }

    let compactTimestamp = String(
      timestamp.unicodeScalars.filter {
        !CharacterSet.whitespacesAndNewlines.contains($0)
      }
    )
    return unit == .month
      ? compactTimestamp.replacingOccurrences(of: ".", with: "") : compactTimestamp
  }

  private static func largestNonZeroUnit(from messageDate: Date, to referenceDate: Date)
    -> NSCalendar.Unit
  {
    let calendarComponents = Calendar.gregorianCurrent.dateComponents(
      [.year, .month, .weekOfMonth, .day, .hour, .minute],
      from: messageDate,
      to: referenceDate
    )

    if (calendarComponents.year ?? 0) > 0 { return .year }
    if (calendarComponents.month ?? 0) > 0 { return .month }
    if (calendarComponents.weekOfMonth ?? 0) > 0 { return .weekOfMonth }
    if (calendarComponents.day ?? 0) > 0 { return .day }
    if (calendarComponents.hour ?? 0) > 0 { return .hour }
    return .minute
  }
}

struct CompactFriendShiftPreviewHeader: View {
  let preview: SharerShiftPreview
  let friendName: String

  var body: some View {
    if let shift = preview.shift, let status = preview.status {
      CompactFriendShiftPreviewTextRow(
        shift: shift,
        friendName: friendName,
        status: status,
        showEarnings: preview.showEarnings,
        currency: preview.currency
      )
    }
  }
}

/// Start and end of a shared shift, with the end moved to the next day for overnight shifts.
struct FriendShiftTiming: Equatable {
  let start: Date
  let end: Date

  init(start: Date, end: Date) {
    self.start = start
    self.end = end
  }

  init?(shift: SharedShiftData) {
    guard
      let interval = SharedShiftInterval(
        date: shift.shift_date, startTime: shift.start_time, endTime: shift.end_time,
        timeZoneIdentifier: shift.ownerTimeZone
      )
    else { return nil }
    self.init(start: interval.start, end: interval.end)
  }

  func status(at now: Date) -> ShiftPreviewStatus {
    if now < start { return .upcoming }
    return now < end ? .active : .past
  }

  /// Fraction of the shift that has elapsed, clamped to 0...1.
  func progress(at now: Date) -> Double {
    let duration = end.timeIntervalSince(start)
    guard duration > 0 else { return 0 }
    return min(1, max(0, now.timeIntervalSince(start) / duration))
  }

  /// "Pågår nå" while active, otherwise a countdown to the start or time since the end.
  func statusText(at now: Date, compact: Bool = false) -> String {
    if status(at: now) == .active {
      return String(localized: .sharingStatusActive)
    }
    return CountdownFormatter.formatRelativeCountdown(
      referenceDate: now > end ? end : start,
      dayBoundaryReferenceDate: start,
      now: now,
      compact: compact
    )
  }

  /// The widest text `statusText(at:)` can show before its wording changes: a countdown on the
  /// start's day is measured at 11 h 59 min 59 s, or 23 h 59 min past 12 hours, since its digits and
  /// omitted parts change its width every minute. Other texts last until midnight.
  func widestStatusText(at now: Date) -> String {
    guard status(at: now) == .upcoming,
      Calendar.gregorianCurrent.isDate(now, inSameDayAs: start)
    else { return statusText(at: now) }
    let widest: TimeInterval = start.timeIntervalSince(now) < 43_200 ? 43_199 : 86_340
    return CountdownFormatter.formatRelativeCountdown(
      referenceDate: now.addingTimeInterval(widest), dayBoundaryReferenceDate: now, now: now)
  }
}

private struct CompactFriendShiftPreviewTextRow: View {
  let shift: SharedShiftData
  let friendName: String
  let status: ShiftPreviewStatus
  let showEarnings: Bool
  let currency: String?

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.scenePhase) private var scenePhase
  @State private var isScrollVisible = true

  private var interval: SharedShiftInterval? {
    SharedShiftInterval(
      date: shift.shift_date, startTime: shift.start_time, endTime: shift.end_time,
      timeZoneIdentifier: shift.ownerTimeZone)
  }

  private var formattedDate: String {
    interval?.dateLabel(locale: .appLocale) ?? shift.shift_date
  }

  private var formattedTimeRange: String {
    interval?.timeRange(locale: .appLocale) ?? ""
  }

  private var formattedEarnings: String {
    CurrencyConfig.format(shift.computed.gross, currency: currency ?? "kr")
  }

  var body: some View {
    // At accessibility sizes the date, time and status stack, so none of them truncates.
    let isStacked = dynamicTypeSize.isAccessibilitySize
    let layout =
      isStacked
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xs))
      : AnyLayout(HStackLayout(alignment: .top, spacing: Spacing.md))

    let schedule: AdaptiveTimelineSchedule =
      if let interval {
        .shiftInterval(
          start: interval.start,
          end: interval.end,
          compact: false,
          activeInterval: 60,
          paused: scenePhase != .active || !isScrollVisible
        )
      } else {
        .periodic(by: 60, paused: true)
      }

    TimelineView(schedule) { context in
      layout {
        dateColumn(isStacked: isStacked)

        if !isStacked {
          Spacer(minLength: Spacing.xs)
        }

        statusColumn(at: context.date, isStacked: isStacked)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.vertical, Spacing.xxs)
    }
    .onScrollVisibilityChange(threshold: 0.01) { isVisible in
      isScrollVisible = isVisible
    }
  }

  private func dateColumn(isStacked: Bool) -> some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      Text(formattedDate)
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(isStacked ? nil : 1)

      Text(formattedTimeRange)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextMuted)
        .lineLimit(isStacked ? nil : 1)
        .environment(\.layoutDirection, .leftToRight)
      if let interval, interval.differs() {
        Text(
          .friendTimeRange(friendName, interval.sourceDescription(locale: .appLocale))
        )
        .font(.tidexCaption)
        .foregroundStyle(Color.tidexTextMuted)
      }
    }
  }

  private func statusColumn(at now: Date, isStacked: Bool) -> some View {
    VStack(alignment: isStacked ? .leading : .trailing, spacing: Spacing.micro) {
      Text(statusText(at: now))
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(isStacked ? nil : 1)
        .fixedSize(horizontal: !isStacked, vertical: isStacked)

      if showEarnings {
        Text(formattedEarnings)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
          .lineLimit(isStacked ? nil : 1)
          .fixedSize(horizontal: !isStacked, vertical: isStacked)
      }
    }
  }

  private func statusText(at now: Date) -> String {
    if let timing = FriendShiftTiming(shift: shift) {
      return timing.statusText(at: now)
    }
    return ""
  }
}
