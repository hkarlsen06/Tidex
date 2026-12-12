import SwiftUI

/// A current or next shift on a 24-hour bar, shown under a calendar. Today's bar has a line at
/// the current time. The caller owns the clock, so it decides which shift to show at `now`.
struct ShiftDayCard: View {
  let interval: SharedShiftInterval
  /// The zone the times and the bar use.
  let zone: TimeZone
  let now: Date
  /// Space between the calendar and the card.
  var topPadding: CGFloat = Spacing.lg
  var showsBar = true

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  var body: some View {
    let bar = interval.dayBar(in: zone, now: now)
    let isActive = interval.status(at: now) == .active
    let timing = FriendShiftTiming(start: interval.start, end: interval.end)
    let status = timing.statusText(at: now)
    let widestStatus = timing.widestStatusText(at: now)
    let date = interval.dateLabel(in: zone, locale: .appLocale)
    let range = interval.timeRange(in: zone, locale: .appLocale)

    VStack(alignment: .leading, spacing: Spacing.md) {
      // The times hold their place while the countdown ticks: the labels shrink to fit beside
      // them, and only accessibility text sizes stack the two.
      if dynamicTypeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xs) {
          labels(status: status, widestStatus: widestStatus, date: date, isActive: isActive)
          timeRange(range)
        }
      } else {
        HStack(alignment: .center, spacing: Spacing.sm) {
          labels(status: status, widestStatus: widestStatus, date: date, isActive: isActive)
            .frame(maxWidth: .infinity, alignment: .leading)
          timeRange(range)
            .fixedSize()
        }
      }

      if showsBar {
        ShiftDayTrack(bar: bar, accent: isActive ? .tidexSuccess : .tidexBlue)
      }
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.card, style: .continuous)
        .fill(Color.tidexSurfacePrimary)
    )
    .tidexContainerMargins()
    .padding(.top, topPadding)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      [status, interval.datedTimeRange(in: zone, locale: .appLocale)].joined(separator: ", "))
  }

  private func labels(status: String, widestStatus: String, date: String, isActive: Bool)
    -> some View
  {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      if isActive {
        HStack(spacing: Spacing.xxs) {
          Circle()
            .fill(Color.tidexSuccess)
            .frame(width: 6, height: 6)
          Text(status)
            .font(.tidexCaptionStrong)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        }
        .foregroundStyle(Color.tidexSuccess)
        .padding(.horizontal, Spacing.xs)
        .padding(.vertical, Spacing.xxs)
        .background(Capsule().fill(Color.tidexSuccess.opacity(0.15)))
      } else {
        countdown(status, widest: widestStatus)
      }
      Text(date)
        .font(.tidexFootnoteMedium)
        .foregroundStyle(Color.tidexTextSecondary)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
  }

  /// One line if the widest text the countdown can show fits, else two lines broken before the
  /// last word, so the countdown keeps its line count as it ticks.
  private func countdown(_ status: String, widest: String) -> some View {
    ViewThatFits(in: .horizontal) {
      Text(widest)
        .lineLimit(1)
        .hidden()
        .overlay(alignment: .leading) {
          Text(status).lineLimit(1)
        }
      Text(Self.brokenBeforeLastWord(status))
        .lineLimit(2)
        .minimumScaleFactor(0.85)
    }
    .font(.tidexHeadline)
    .monospacedDigit()
    .foregroundStyle(Color.tidexTextPrimary)
  }

  private static func brokenBeforeLastWord(_ text: String) -> String {
    guard let space = text.lastIndex(of: " ") else { return text }
    return text.replacingCharacters(in: space...space, with: "\n")
  }

  private func timeRange(_ range: String) -> some View {
    Text(range)
      .font(.system(.title2, design: .rounded).weight(.bold))
      .monospacedDigit()
      .foregroundStyle(Color.tidexTextPrimary)
      .lineLimit(1)
      .minimumScaleFactor(0.65)
      .environment(\.layoutDirection, .leftToRight)
  }
}

/// A 24-hour track with the shift as a filled segment and, on today's bar, a line at the
/// current time. A gap cut around the line keeps it visible on the segment in either theme.
private struct ShiftDayTrack: View {
  let bar: ShiftDayBar
  let accent: Color

  @ScaledMetric(relativeTo: .caption) private var trackHeight: CGFloat = 6

  var body: some View {
    VStack(spacing: Spacing.xs) {
      GeometryReader { geo in
        let totalWidth = geo.size.width.layoutLength()
        let spanWidth = totalWidth * (bar.span.upperBound - bar.span.lowerBound)
        let width = min(totalWidth, max(trackHeight, spanWidth))
        let start = min(totalWidth - width, totalWidth * bar.span.lowerBound)
        Capsule()
          .fill(Color.tidexTextMuted.opacity(0.18))
          .overlay(alignment: .leading) {
            Capsule()
              .fill(accent)
              .frame(width: width)
              .offset(x: start)
          }
          .overlay(alignment: .leading) {
            if let now = bar.now {
              nowLine.offset(x: totalWidth * now - 3.5)
            }
          }
          .compositingGroup()
      }
      .frame(height: trackHeight)

      HStack {
        ForEach(["00", "06", "12", "18", "24"], id: \.self) { label in
          Text(verbatim: label)
            .font(.tidexMicro.weight(.medium))
            .monospacedDigit()
            .foregroundStyle(Color.tidexTextMuted)
          if label != "24" { Spacer(minLength: 0) }
        }
      }
    }
    .padding(.top, Spacing.xxs)
    .environment(\.layoutDirection, .leftToRight)
    .accessibilityHidden(true)
  }

  /// Seven points wide: the line and the gap erased on each side of it.
  private var nowLine: some View {
    ZStack {
      Capsule()
        .frame(width: 7, height: trackHeight + 14)
        .blendMode(.destinationOut)
      Capsule()
        .fill(Color.tidexTextPrimary)
        .frame(width: 3, height: trackHeight + 10)
    }
  }
}
