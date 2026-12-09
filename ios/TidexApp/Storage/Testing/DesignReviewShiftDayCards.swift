#if DEBUG
  import SwiftUI

  /// The calendar's next-shift card with its longest status texts: a shift in progress, a
  /// countdown with hours, minutes and seconds, and one under an hour.
  internal struct DesignReviewShiftDayCards: View {
    private let zone = TimeZone(identifier: "Europe/Oslo") ?? .current

    internal var body: some View {
      ScrollView {
        VStack(spacing: 0) {
          card(start: "12:00", end: "20:00", secondsBeforeStart: -7_200)
          card(start: "22:00", end: "06:00", secondsBeforeStart: 7 * 3_600 + 46 * 60 + 33)
          card(start: "16:00", end: "24:00", secondsBeforeStart: 44 * 60 + 58)
        }
      }
      .background(Color.tidexBackground)
    }

    @ViewBuilder
    private func card(start: String, end: String, secondsBeforeStart: TimeInterval) -> some View {
      if let interval = SharedShiftInterval(
        date: "2026-12-09", startTime: start, endTime: end, timeZoneIdentifier: zone.identifier)
      {
        ShiftDayCard(
          interval: interval, zone: zone,
          now: interval.start.addingTimeInterval(-secondsBeforeStart))
      }
    }
  }
#endif
