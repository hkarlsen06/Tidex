import SwiftUI

/// A single field keeps its focus when the row moves between one and two lines.
struct OvertimeInputRow<Value: View>: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let title: LocalizedStringResource
  @ViewBuilder let value: Value

  var body: some View {
    let stacked = dynamicTypeSize >= .xxLarge
    let layout =
      stacked
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xxs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
    layout {
      Text(title)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityHidden(true)
      if !stacked { Spacer(minLength: 0) }
      value
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, stacked ? Spacing.sm : Spacing.xxs)
    .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
  }
}

struct OvertimeRateRow: View {
  let title: String
  let subtitle: String
  let percent: String
  let pay: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: Spacing.sm) {
        OvertimeRowContent(title: title, subtitle: subtitle, percent: percent, pay: pay)
        Image(systemName: "chevron.forward")
          .font(.tidexCaption)
          .foregroundStyle(Color.tidexTextMuted)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .frame(minHeight: 52)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityElement(children: .combine)
  }
}

/// A rule from the agreement for set dates. It shows the next dates, and every date when opened.
struct OvertimeCalendarRow: View {
  let rule: OvertimeRuleDraft
  let percent: String
  let pay: String

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var isExpanded = false

  var body: some View {
    Button {
      MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
        isExpanded.toggle()
      }
    } label: {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        HStack(spacing: Spacing.sm) {
          OvertimeRowContent(title: title, subtitle: subtitle, percent: percent, pay: pay)
          Image(systemName: "chevron.down")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .rotationEffect(.degrees(isExpanded ? 180 : 0))
            .accessibilityHidden(true)
        }
        if isExpanded {
          Text(verbatim: allDates)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .frame(minHeight: 52)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityElement(children: .combine)
    .accessibilityValue(
      isExpanded ? Text(.settingsAccessibilityExpanded) : Text(.settingsAccessibilityCollapsed))
  }

  private var time: String {
    let start = OvertimeConfig.timeToMinutes(rule.from) ?? 0
    let end = OvertimeConfig.timeToMinutes(rule.to) ?? OvertimeRate.dayMinutes
    return OvertimeRateText.time(start, end)
  }

  private var title: String {
    guard rule.dates != nil else { return OvertimeRateText.days(rule.days) }
    let names = shownDates.prefix(3).map {
      $0.formatted(.dateTime.day().month(.abbreviated).locale(.appLocale))
    }
    return names.joined(separator: ", ") + (shownDates.count > 3 ? " \u{2026}" : "")
  }

  /// Upcoming dates, or every date when none are left.
  private var shownDates: [Date] {
    let dates = Self.sorted(rule.dates ?? rule.excludedDates ?? [])
    let upcoming = dates.filter { $0 >= Calendar.gregorianCurrent.startOfDay(for: .now) }
    return upcoming.isEmpty ? dates : upcoming
  }

  private var subtitle: String {
    guard rule.dates == nil else { return time }
    return String(localized: .settingsPayEditorOvertimeExceptDates(time))
  }

  private var allDates: String {
    let list =
      shownDates
      .map { $0.formatted(.dateTime.day().month(.abbreviated).year().locale(.appLocale)) }
      .joined(separator: ", ")
    return rule.dates == nil ? String(localized: .settingsPayEditorOvertimeNotOn(list)) : list
  }

  private static func sorted(_ dates: [String]) -> [Date] {
    Array(Set(dates.compactMap { Date.fromISODateString($0) })).sorted()
  }
}

/// The name and hours of a rate on the left, its percentage and hourly pay on the right.
struct OvertimeRowContent: View {
  let title: String
  let subtitle: String
  let percent: String
  let pay: String

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) {
        descriptionLabel
        Spacer(minLength: 0)
        amounts(alignment: .trailing)
      }
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        descriptionLabel
        amounts(alignment: .leading)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var descriptionLabel: some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      Text(verbatim: title)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
      Text(verbatim: subtitle)
        .font(.tidexFootnote)
        .monospacedDigit()
        .foregroundStyle(Color.tidexTextSecondary)
    }
  }

  private func amounts(alignment: HorizontalAlignment) -> some View {
    VStack(alignment: alignment, spacing: Spacing.micro) {
      Text(verbatim: percent)
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexBlueText)
      Text(verbatim: pay)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .monospacedDigit()
  }
}

// MARK: - Text

/// The words the overtime editor uses for a rate.
enum OvertimeRateText {
  static func title(_ rate: OvertimeRate) -> String {
    switch rate.days {
    case .publicHolidays: String(localized: .settingsPayEditorOvertimePublicHolidays)
    case .week(let days, _): Self.days(days)
    }
  }

  static func subtitle(_ rate: OvertimeRate) -> String {
    let time = time(rate.start, rate.end)
    guard case .week(let days, true) = rate.days, days != OvertimeRate.allDays else { return time }
    return String(localized: .settingsPayEditorOvertimeAlsoHolidays(time))
  }

  static func days(_ days: Set<Int>) -> String {
    let sorted = days.sorted()
    switch sorted {
    case Array(1...7): return String(localized: .settingsPayEditorOvertimeEveryDay)
    case Array(1...5): return String(localized: .daysWeekdays)
    case [6, 7]: return String(localized: .daysWeekend)
    default:
      guard let first = sorted.first, let last = sorted.last else { return "" }
      if sorted.count == 1 {
        return OnboardingWeekday.name(for: first).capitalized(with: .appLocale)
      }
      // Three or more days in a row read as a range, such as Mon–Sat.
      if sorted.count >= 3, last - first == sorted.count - 1 {
        return "\(shortName(first))\u{2013}\(shortName(last))"
      }
      return sorted.map(shortName).joined(separator: ", ")
    }
  }

  static func time(_ start: Int, _ end: Int) -> String {
    guard start != 0 || end != OvertimeRate.dayMinutes else {
      return String(localized: .settingsPayEditorOvertimeAllDay)
    }
    return "\(OvertimeRate.time(start))\u{2013}\(OvertimeRate.time(end))"
  }

  static func percent(_ value: Double) -> String {
    "+" + (value / 100).formatted(.percent.precision(.fractionLength(0...2)).locale(.appLocale))
  }

  /// "+50 %" for one percentage, "+50–100 %" for several.
  static func percentRange(_ values: [Double]) -> String {
    guard let low = values.min(), let high = values.max() else { return "" }
    guard low != high else { return percent(low) }
    let lowNumber = low.formatted(.number.precision(.fractionLength(0...2)).locale(.appLocale))
    return "+\(lowNumber)\u{2013}" + percent(high).dropFirst()
  }

  private static func shortName(_ day: Int) -> String {
    switch day {
    case 1: String(localized: .daysShortMon)
    case 2: String(localized: .daysShortTue)
    case 3: String(localized: .daysShortWed)
    case 4: String(localized: .daysShortThu)
    case 5: String(localized: .daysShortFri)
    case 6: String(localized: .daysShortSat)
    default: String(localized: .daysShortSun)
    }
  }
}
