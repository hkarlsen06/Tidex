import SwiftUI

/// A friend's current or next shift, shown under their calendar. The times and the bar use the
/// clock the schedule shows.
struct FriendShiftDayCard: View {
  let interval: SharedShiftInterval
  /// The viewer's zone, or the friend's when the schedule shows their time.
  let zone: TimeZone

  @Environment(\.scenePhase) private var scenePhase
  @State private var isScrollVisible = true

  var body: some View {
    TimelineView(
      AdaptiveTimelineSchedule.shiftInterval(
        start: interval.start,
        end: interval.end,
        compact: false,
        activeInterval: 60,
        stopAfterDayEnds: true,
        zone: zone,
        paused: scenePhase != .active || !isScrollVisible
      )
    ) { context in
      // A shift that ended before today says nothing about the friend's day.
      if interval.dayBar(in: zone, now: context.date).now != nil
        || interval.status(at: context.date) != .past
      {
        ShiftDayCard(interval: interval, zone: zone, now: context.date)
      }
    }
    .onScrollVisibilityChange(threshold: 0.01) { isVisible in
      isScrollVisible = isVisible
    }
  }
}
