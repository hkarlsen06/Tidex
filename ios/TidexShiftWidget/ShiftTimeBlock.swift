import SwiftUI
import WidgetKit

/// The middle of the small shift widgets: the start and end time, "Done" once today's shift is
/// over, or how many days ago a past shift was.
struct ShiftTimeBlock<Entry: ShiftTimelineEntry>: View {
  let entry: Entry
  let startTime: String
  let endTime: String

  @Environment(\.widgetRenderingMode) private var renderingMode

  private var emphasized: Color {
    entry.hasShift ? renderingMode.primaryText : renderingMode.mutedText
  }

  var body: some View {
    VStack(spacing: -6) {
      if entry.layoutState == .pastShift {
        let days = abs(entry.daysRemaining)
        WidgetDayCount(
          days: days,
          label: days == 1 ? String(localized: .widgetDay) : String(localized: .widgetDays),
          detail: String(localized: .widgetAgo), color: emphasized)
      } else if entry.shiftHasEnded {
        Text(.widgetDoneCapitalized)
          .font(.system(size: 36, weight: .bold))
          .foregroundStyle(emphasized)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
      } else {
        // The start stands out until the shift starts, then the end does.
        time(startTime, isEmphasized: !entry.shiftHasStarted)
        time(endTime, isEmphasized: entry.shiftHasStarted)
      }
    }
  }

  private func time(_ time: String, isEmphasized: Bool) -> some View {
    Text(time)
      .font(.system(size: 32, weight: isEmphasized ? .bold : .medium))
      .monospacedDigit()
      .foregroundStyle(isEmphasized ? emphasized : renderingMode.secondaryText)
      .lineLimit(1)
  }
}

/// The days left until a shift more than a day away.
struct ShiftDaysLeft: View {
  let days: Int

  @Environment(\.widgetRenderingMode) private var renderingMode

  var body: some View {
    WidgetDayCount(
      days: days, label: String(localized: .widgetDays), detail: String(localized: .widgetLeft),
      color: renderingMode.primaryText)
  }
}

/// A large number beside two stacked words, such as "3 days left".
private struct WidgetDayCount: View {
  let days: Int
  let label: String
  let detail: String
  let color: Color

  var body: some View {
    HStack(alignment: .center, spacing: 4) {
      Text("\(days)")
        .font(.system(size: 72, weight: .bold))
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.5)

      VStack(alignment: .leading, spacing: -4) {
        Text(label)
        Text(detail)
      }
      .font(.system(size: 24, weight: .semibold))
      .lineLimit(1)
    }
    .foregroundStyle(color)
  }
}
