import SwiftUI

struct StatsWeeksSection: View {
  let weeks: StatsLattice.Weeks

  @Environment(\.userCurrency) private var currency
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var pinnedDay: Int?

  private var isStacked: Bool { dynamicTypeSize.isAccessibilitySize }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      StatsSectionHeader(title: .statsWeeksTitle, sentence: headline, hasLegend: true) { legend }
      ViewThatFits(in: .horizontal) {
        if !isStacked {
          calendar(stacked: false)
            .frame(minWidth: StatsWeekRow.inlineWidth)
        }
        calendar(stacked: true)
      }
      .padding(.top, StatsRhythm.headerToBody)
      Text(readout)
        .monospacedDigit()
        .statsSlot(lines: isStacked ? 2 : 1)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .padding(.top, Spacing.mlg)
    }
    .onChange(of: weeks.month) {
      pinnedDay = nil
    }
  }

  private var legend: some View {
    HStack(spacing: Spacing.xxs) {
      Circle()
        .fill(Color.tidexBlue)
        .frame(width: 8, height: 8)
        .accessibilityHidden(true)
      Text(.statsWeeksWorked)
        .padding(.trailing, Spacing.xxs)
      Circle()
        .strokeBorder(Color.tidexBlueText, lineWidth: 1.5)
        .frame(width: 8, height: 8)
        .accessibilityHidden(true)
      Text(.statsWeeksScheduled)
    }
    .fontWeight(.regular)
  }

  private func calendar(stacked: Bool) -> some View {
    VStack(spacing: Spacing.xs) {
      weekdayHeader(stacked: stacked)
      grid(stacked: stacked)
    }
  }

  private func weekdayHeader(stacked: Bool) -> some View {
    HStack(spacing: 0) {
      Text(.statsWeeksWeekColumn)
        .frame(width: StatsWeekRow.weekColumnWidth - Spacing.xs, alignment: .trailing)
        .padding(.trailing, Spacing.xs)
      ForEach(Array(StatsFormat.weekdayLetters.enumerated()), id: \.offset) { _, letter in
        Text(letter)
          .frame(maxWidth: .infinity)
      }
      Text(.statsWeeksTotalColumn)
        .frame(width: stacked ? 0 : StatsWeekRow.totalColumnWidth, alignment: .trailing)
        .opacity(stacked ? 0 : 1)
    }
    .statsSlot()
    .font(.tidexMicro.weight(.medium))
    .foregroundStyle(Color.tidexTextMuted)
    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    .accessibilityHidden(true)
  }

  private func grid(stacked: Bool) -> some View {
    VStack(spacing: 0) {
      ForEach(weeks.rows) { row in
        StatsWeekRow(row: row, pinnedDay: pinnedDay, isStacked: stacked, onTapDay: togglePin)
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(Text(.statsWeeksTitle))
    .accessibilityChartDescriptor(chartDescriptor)
    .accessibilityIdentifier("stats.weeks.grid")
  }

  private func togglePin(_ day: Int) {
    Haptics.play(.selection)
    pinnedDay = pinnedDay == day ? nil : day
  }

  // MARK: Copy

  private var days: [DayStats] {
    weeks.rows.flatMap(\.cells).compactMap(\.dayStats)
  }

  private var headline: AttributedString {
    let month = StatsFormat.monthName(weeks.month, withYear: weeks.showsYear)
    switch weeks.headline {
    case .noShifts:
      return StatsFormat.plain(
        String(localized: .shiftsEmptyNoShiftsInMonth(month)), color: .tidexTextMuted)
    case .noPay:
      return StatsFormat.plain(String(localized: .statsNoPayIn(month)), color: .tidexTextMuted)
    case .soFar(let amount, let week):
      return StatsFormat.plain(String(localized: .statsWeeksSoFar(money(amount), week)))
    case .best(let week, let amount):
      return StatsFormat.plain(String(localized: .statsWeeksBest(week, money(amount))))
    case .busiestAhead(let week):
      return StatsFormat.plain(String(localized: .statsWeeksBusiestAhead(week)))
    case .total(let amount):
      return StatsFormat.plain(String(localized: .statsYearTotal(money(amount), month)))
    }
  }

  private var readout: String {
    if let pinnedDay, let day = days.first(where: { $0.day == pinnedDay }) {
      return dayLine(day)
    }
    switch weeks.readout {
    case .day(let day): return dayLine(day)
    case .bestDay(let day): return String(localized: .statsWeeksBestDay(payLine(day)))
    case .biggestDay(let day): return String(localized: .statsWeeksBiggestDay(payLine(day)))
    case .hint: return String(localized: .statsWeeksHint)
    }
  }

  private func dayLine(_ day: DayStats) -> String {
    dayParts(day).joined(separator: " · ")
  }

  private func dayParts(_ day: DayStats) -> [String] {
    let date = StatsFormat.weekdayAndDate(weeks.month, day: day.day)
    if day.shifts > 0 {
      return [
        date,
        String(localized: .commonShiftCount(day.shifts + day.otherCurrencyShifts)),
        String(localized: .statsWeeksHours(StatsFormat.hours(day.hours))),
        money(day.earnings),
      ]
    }
    if day.otherCurrencyShifts > 0 {
      return [date, String(localized: .statsWeeksOtherCurrencyShift)]
    }
    return [date, String(localized: .statsWeeksNoShift)]
  }

  private func payLine(_ day: DayStats) -> String {
    [StatsFormat.weekdayAndDate(weeks.month, day: day.day), money(day.earnings)]
      .joined(separator: " · ")
  }

  private func money(_ amount: Double) -> String {
    StatsFormat.money(amount, currency: currency)
  }

  private var chartDescriptor: StatsCategoryChartDescriptor {
    StatsCategoryChartDescriptor(
      title: String(localized: .statsWeeksTitle),
      summary: String(headline.characters),
      categoryAxisTitle: String(localized: .statsAccessibilityAxisDay),
      valueAxisTitle: String(localized: .shiftsEarningsSection),
      // A row is one VoiceOver element, so the chart carries what a tap on a day shows.
      points: days.map { day in
        StatsCategoryChartDescriptor.Point(
          category: StatsFormat.weekdayAndDate(weeks.month, day: day.day),
          value: day.earnings,
          label: dayParts(day).joined(separator: ", "))
      },
      formatValue: { [currency] in StatsFormat.money($0, currency: currency) }
    )
  }
}

private struct StatsWeekRow: View {
  static let weekColumnWidth: CGFloat = 34
  static let totalColumnWidth: CGFloat = 82
  static let inlineWidth: CGFloat =
    weekColumnWidth + 7 * StatsDayMark.selectionDiameter + totalColumnWidth

  let row: StatsLattice.WeekRow
  let pinnedDay: Int?
  let isStacked: Bool
  let onTapDay: (Int) -> Void

  @Environment(\.userCurrency) private var currency

  private var hasDays: Bool { row.cells.contains { $0.dayStats != nil } }

  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      HStack(spacing: 0) {
        weekNumber
        ForEach(0..<row.cells.count, id: \.self) { column in
          StatsDayMark(
            cell: row.cells[column],
            isPinned: pinnedDay != nil && row.cells[column].dayStats?.day == pinnedDay,
            onTap: onTapDay
          )
        }
        total
          .frame(width: isStacked ? 0 : Self.totalColumnWidth, alignment: .trailing)
          .opacity(isStacked ? 0 : 1)
      }
      .frame(height: StatsRhythm.row)
      if isStacked {
        total.statsSlot(alignment: .trailing)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(.statsAccessibilityWeek(row.isoWeek)))
    .accessibilityValue(Text(accessibilityValue))
  }

  private var weekNumber: some View {
    Text(row.isoWeek, format: .number.grouping(.never))
      .font(row.isCurrent ? .tidexCaptionStrong : .tidexCaptionRegular)
      .foregroundStyle(row.isCurrent ? Color.tidexBlueText : Color.tidexTextMuted)
      .monospacedDigit()
      .lineLimit(1)
      .minimumScaleFactor(0.6)
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .frame(width: Self.weekColumnWidth - Spacing.xs, alignment: .trailing)
      .padding(.trailing, Spacing.xs)
      .background(alignment: .leading) {
        Capsule()
          .fill(Color.tidexBlue)
          .frame(width: 3, height: 18)
          .opacity(row.isCurrent ? 1 : 0)
      }
  }

  private var total: some View {
    HStack(spacing: Spacing.micro) {
      Image(systemName: "star.fill")
        .font(.tidexMicro)
        .opacity(row.isBest ? 1 : 0)
        .accessibilityHidden(true)
      Text(totalText)
        .fontWeight(row.isBest ? .semibold : .regular)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.6)
    }
    .font(.tidexFootnote)
    .foregroundStyle(totalColor)
  }

  private var totalText: String {
    guard hasDays else { return "" }
    return row.total > 0 ? StatsFormat.money(row.total, currency: currency) : "–"
  }

  /// A sum that is only scheduled is muted, so it does not read as money earned.
  private var totalColor: Color {
    if row.isPlannedOnly { return .tidexTextMuted }
    if row.isBest { return .tidexTextPrimary }
    return row.total > 0 ? .tidexTextSecondary : .tidexTextMuted
  }

  private var accessibilityValue: String {
    var parts = [
      row.total > 0 ? StatsFormat.money(row.total, currency: currency) : "–",
      String(localized: .commonShiftCount(row.shiftCount)),
    ]
    if row.isPlannedOnly {
      parts.append(String(localized: .statsWeeksScheduled))
    }
    if row.isCurrent {
      parts.append(String(localized: .statsChartsWeeklyChartThisWeek))
    }
    if row.isBest {
      parts.append(String(localized: .statsAccessibilityBestWeek))
    }
    return parts.joined(separator: ", ")
  }
}

/// A day's mark. Every layer is always present and only changes size or opacity, so a month
/// change animates the marks in place.
private struct StatsDayMark: View {
  static let selectionDiameter: CGFloat = 33

  let cell: StatsLattice.DayCell
  let isPinned: Bool
  let onTap: (Int) -> Void

  var body: some View {
    Button {
      if let day = cell.dayStats?.day { onTap(day) }
    } label: {
      marks
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
    }
    .disabled(cell.dayStats == nil)
    .buttonStyle(StatsChartButtonStyle())
    .accessibilityAddTraits(isPinned ? .isSelected : [])
  }

  private var marks: some View {
    ZStack {
      Circle()
        .fill(Color.tidexTextMuted)
        .frame(width: 4, height: 4)
        .opacity(dotOpacity)
      Circle()
        .fill(Color.tidexBlue)
        .frame(width: fillDiameter, height: fillDiameter)
      Circle()
        .strokeBorder(Color.tidexBlueText, lineWidth: 2)
        .frame(width: ringDiameter, height: ringDiameter)
        .opacity(ringDiameter > 0 ? 1 : 0)
      StatsDiamond()
        .stroke(Color.tidexTextSecondary, lineWidth: 1.6)
        .frame(width: diamondSize, height: diamondSize)
        .offset(x: hasMark ? 11 : 0, y: hasMark ? -11 : 0)
        .opacity(hasOtherCurrency ? 1 : 0)
      Circle()
        .stroke(Color.tidexTextPrimary.opacity(0.7), lineWidth: 1.5)
        .frame(width: Self.selectionDiameter, height: Self.selectionDiameter)
        .opacity(cell.isToday && !isPinned ? 1 : 0)
      Circle()
        .stroke(Color.tidexBlueText, lineWidth: 2)
        .frame(width: Self.selectionDiameter, height: Self.selectionDiameter)
        .opacity(isPinned ? 1 : 0)
    }
  }

  private var mark: StatsLattice.DayMark {
    if case .day(_, let mark, _) = cell { mark } else { .empty }
  }

  /// Area grows with pay, from a 10-point circle for an unpaid shift to 26 points.
  private func diameter(_ share: Double) -> CGFloat {
    2 * (5 + 8 * CGFloat(share.squareRoot()))
  }

  private var fillDiameter: CGFloat {
    if case .worked(let share) = mark { diameter(share) } else { 0 }
  }

  private var ringDiameter: CGFloat {
    if case .scheduled(let share) = mark { diameter(share) } else { 0 }
  }

  private var hasMark: Bool { mark != .empty }

  private var hasOtherCurrency: Bool { (cell.dayStats?.otherCurrencyShifts ?? 0) > 0 }

  private var diamondSize: CGFloat { hasMark ? 7 : 12 }

  private var dotOpacity: Double {
    switch cell {
    case .outside: 0.22
    case .day: hasMark || hasOtherCurrency ? 0 : 0.82
    }
  }
}

private struct StatsDiamond: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: rect.midX, y: rect.minY))
    path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
    path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
    path.addLine(to: CGPoint(x: rect.minX, y: rect.midY))
    path.closeSubpath()
    return path
  }
}
