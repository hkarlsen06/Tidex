import Foundation

// MARK: - Pay Period

/// How a job groups worked days into payouts. Stored as JSON in `jobs.pay_period`.
/// A job without a stored value uses `.calendarMonth`.
enum PayPeriod: Hashable, Sendable {
  /// A month-long period starting on `startDay` (1-28). Start day 1 is the calendar month.
  /// `payoutMonthOffset` is 0 when pay comes in the month the period ends, 1 for the month after.
  case monthly(startDay: Int, payoutMonthOffset: Int)
  /// 14-day periods. `anchorEnd` is the last day (yyyy-MM-dd) of any one period.
  /// Payday is `payoutDelayDays` after each period ends.
  case biweekly(anchorEnd: String, payoutDelayDays: Int)

  static let calendarMonth = PayPeriod.monthly(startDay: 1, payoutMonthOffset: 1)

  static let startDayRange = 1...28
  static let payoutDelayRange = 0...27

  var isCalendarMonth: Bool { self == .calendarMonth }

  var isBiweekly: Bool {
    if case .biweekly = self { return true }
    return false
  }
}

extension PayPeriod: Codable {
  private enum Kind: String, Codable {
    case monthly
    case biweekly
  }

  private enum CodingKeys: String, CodingKey {
    case type
    case startDay
    case payoutMonthOffset
    case anchorEnd
    case payoutDelayDays
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    switch try container.decode(Kind.self, forKey: .type) {
    case .monthly:
      let startDay = try container.decode(Int.self, forKey: .startDay)
      let offset = try container.decode(Int.self, forKey: .payoutMonthOffset)
      guard Self.startDayRange.contains(startDay), (0...1).contains(offset) else {
        throw DecodingError.dataCorruptedError(
          forKey: .startDay, in: container, debugDescription: "Invalid monthly pay period")
      }
      self = .monthly(startDay: startDay, payoutMonthOffset: offset)

    case .biweekly:
      let anchorEnd = try container.decode(String.self, forKey: .anchorEnd)
      let delay = try container.decode(Int.self, forKey: .payoutDelayDays)
      guard PayPeriodCalendar.date(anchorEnd) != nil, Self.payoutDelayRange.contains(delay) else {
        throw DecodingError.dataCorruptedError(
          forKey: .anchorEnd, in: container, debugDescription: "Invalid biweekly pay period")
      }
      self = .biweekly(anchorEnd: anchorEnd, payoutDelayDays: delay)
    }
  }

  func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    switch self {
    case .monthly(let startDay, let offset):
      try container.encode(Kind.monthly, forKey: .type)
      try container.encode(startDay, forKey: .startDay)
      try container.encode(offset, forKey: .payoutMonthOffset)

    case .biweekly(let anchorEnd, let delay):
      try container.encode(Kind.biweekly, forKey: .type)
      try container.encode(anchorEnd, forKey: .anchorEnd)
      try container.encode(delay, forKey: .payoutDelayDays)
    }
  }

  /// JSON string for local storage, or nil for the calendar-month default.
  var storageJSON: String? {
    guard !isCalendarMonth, let data = try? JSONEncoder().encode(self) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  /// Decodes a stored JSON string. Missing or invalid values fall back to the calendar month.
  static func fromStorageJSON(_ json: String?) -> PayPeriod {
    guard let data = json?.data(using: .utf8),
      let period = try? JSONDecoder().decode(PayPeriod.self, from: data)
    else {
      return .calendarMonth
    }
    return period
  }
}

struct PaydayChange: Codable, Hashable, Sendable {
  let lastWindowEnd: String
  let payrollDay: Int

  static let historyLimit = 50

  private enum CodingKeys: String, CodingKey {
    case lastWindowEnd = "until"
    case payrollDay = "payroll_day"
  }
}

extension [PaydayChange] {
  var isValidPaydayHistory: Bool {
    count <= PaydayChange.historyLimit
      && allSatisfy {
        PayPeriodCalendar.adding(days: 0, to: $0.lastWindowEnd) == $0.lastWindowEnd
          && (1...31).contains($0.payrollDay)
      }
      && zip(self, dropFirst()).allSatisfy { $0.lastWindowEnd < $1.lastWindowEnd }
  }

  var paydayHistoryStorageJSON: String? {
    guard !isEmpty, let data = try? JSONEncoder().encode(self) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func paydayHistory(fromStorageJSON json: String?) -> Self {
    guard let data = json?.data(using: .utf8),
      let history = try? JSONDecoder().decode(Self.self, from: data)
    else {
      return []
    }
    return history.validPaydayHistory
  }

  var validPaydayHistory: Self { isValidPaydayHistory ? self : [] }
}

struct PayPeriodChange: Codable, Hashable, Sendable {
  let lastWindowEnd: String
  let payPeriod: PayPeriod

  static let historyLimit = 50

  private enum CodingKeys: String, CodingKey {
    case lastWindowEnd = "until"
    case payPeriod = "pay_period"
  }
}

extension [PayPeriodChange] {
  var isValidPayPeriodHistory: Bool {
    count <= PayPeriodChange.historyLimit
      && allSatisfy { PayPeriodCalendar.adding(days: 0, to: $0.lastWindowEnd) == $0.lastWindowEnd }
      && zip(self, dropFirst()).allSatisfy { $0.lastWindowEnd < $1.lastWindowEnd }
  }

  var payPeriodHistoryStorageJSON: String? {
    guard !isEmpty, let data = try? JSONEncoder().encode(self) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func payPeriodHistory(fromStorageJSON json: String?) -> Self {
    guard let data = json?.data(using: .utf8),
      let history = try? JSONDecoder().decode(Self.self, from: data)
    else {
      return []
    }
    return history.validPayPeriodHistory
  }

  var validPayPeriodHistory: Self { isValidPayPeriodHistory ? self : [] }
}

// MARK: - Pay Period Timeline

/// A job's pay period over time. A window ending on or before an entry's `lastWindowEnd` is in
/// that entry's period, and later windows are in `current`.
struct PayPeriodTimeline: Hashable, Sendable {
  let current: PayPeriod
  let history: [PayPeriodChange]

  /// Drops entries that keep the period of the stretch after them. Old builds and the assistant
  /// write `current` alone, which can make the last entry equal to it.
  init(current: PayPeriod, history: [PayPeriodChange]) {
    let nextPeriods = history.dropFirst().map(\.payPeriod) + [current]
    self.current = current
    self.history = zip(history, nextPeriods).filter { $0.payPeriod != $1 }.map(\.0)
  }

  /// One period for every window.
  static func always(_ period: PayPeriod) -> PayPeriodTimeline {
    PayPeriodTimeline(current: period, history: [])
  }

  /// The days paid under one period. `first` is nil before the earliest change and `last` is nil
  /// for the current period.
  struct Stretch: Equatable, Sendable {
    let period: PayPeriod
    let first: String?
    let last: String?
  }

  var stretches: [Stretch] {
    (0...history.count).map(stretch(at:))
  }

  func stretch(containing dateISO: String) -> Stretch {
    stretch(at: history.firstIndex { $0.lastWindowEnd >= dateISO } ?? history.count)
  }

  private func stretch(at index: Int) -> Stretch {
    let first =
      index > 0 ? PayPeriodCalendar.adding(days: 1, to: history[index - 1].lastWindowEnd) : nil
    guard index < history.count else { return Stretch(period: current, first: first, last: nil) }
    return Stretch(
      period: history[index].payPeriod, first: first, last: history[index].lastWindowEnd)
  }

  var exceedsHistoryLimit: Bool { history.count > PayPeriodChange.historyLimit }

  /// `nil` applies `period` to every window. Otherwise windows up to the end of the window
  /// containing `lastWindowEnd` keep the period they had, and later ones use `period`.
  func changingPayPeriod(to period: PayPeriod, afterWindowEnding lastWindowEnd: String?)
    -> PayPeriodTimeline
  {
    guard let lastWindowEnd else { return .always(period) }
    let stretch = stretch(containing: lastWindowEnd)
    guard let natural = stretch.period.naturalBounds(containing: lastWindowEnd),
      let lastOldEnd = stretch.clip(natural)?.end
    else { return self }
    let kept = history.filter { $0.lastWindowEnd < lastOldEnd }
    let boundary = PayPeriodChange(lastWindowEnd: lastOldEnd, payPeriod: stretch.period)
    return PayPeriodTimeline(current: period, history: kept + [boundary])
  }
}

extension PayPeriodTimeline.Stretch {
  fileprivate func clip(_ natural: (start: String, end: String)) -> (start: String, end: String)? {
    let start = max(natural.start, first ?? natural.start)
    let end = min(natural.end, last ?? natural.end)
    return start <= end ? (start, end) : nil
  }
}

extension PayPeriod {
  /// The period's own window around a day, before a change cuts it.
  fileprivate func naturalBounds(containing dateISO: String) -> (start: String, end: String)? {
    guard let date = PayPeriodCalendar.components(dateISO) else { return nil }
    switch self {
    case .monthly(let startDay, _):
      var start = (year: date.year, month: date.month)
      if date.day < startDay {
        start = PayPeriodCalendar.previousYearMonth(from: start)
      }
      return Self.monthlyBounds(startYM: start, startDay: startDay)

    case .biweekly(let anchorEnd, _):
      guard let days = PayPeriodCalendar.daysBetween(anchorEnd, dateISO) else { return nil }
      // Round up to the end of the 14-day block containing the date.
      let blocks = Int((Double(days) / 14).rounded(.up))
      return Self.biweeklyBounds(anchorEnd: anchorEnd, blockOffset: blocks)
    }
  }

  /// The natural windows that can be paid in a month, earliest first. The payout month of a
  /// monthly window is its end month plus 0 or 1, so only windows ending this month or the month
  /// before qualify.
  fileprivate func naturalBounds(possiblyPaidInYear year: Int, month: Int)
    -> [(start: String, end: String)]
  {
    switch self {
    case .monthly(let startDay, _):
      let thisMonth = (year: year, month: month)
      return [PayPeriodCalendar.previousYearMonth(from: thisMonth), thisMonth]
        .map { endYM in
          startDay == 1 ? endYM : PayPeriodCalendar.previousYearMonth(from: endYM)
        }
        .compactMap { Self.monthlyBounds(startYM: $0, startDay: startDay) }

    case .biweekly(let anchorEnd, let delay):
      let firstDay = String(format: "%04d-%02d-01", year, month)
      let lastDay = String(
        format: "%04d-%02d-%02d", year, month,
        PayPeriodCalendar.daysInMonth(year: year, month: month))
      guard let daysToMonthStart = PayPeriodCalendar.daysBetween(anchorEnd, firstDay) else {
        return []
      }
      // First block whose payday (end + delay) is on or after the 1st.
      var block = Int((Double(daysToMonthStart - delay) / 14).rounded(.up))
      var result: [(start: String, end: String)] = []
      while let bounds = Self.biweeklyBounds(anchorEnd: anchorEnd, blockOffset: block),
        let payout = PayPeriodCalendar.adding(days: delay, to: bounds.end), payout <= lastDay
      {
        result.append(bounds)
        block += 1
      }
      return result
    }
  }

  private static func monthlyBounds(startYM: (year: Int, month: Int), startDay: Int)
    -> (start: String, end: String)?
  {
    let start = String(format: "%04d-%02d-%02d", startYM.year, startYM.month, startDay)
    let nextStartYM = PayPeriodCalendar.nextYearMonth(from: startYM)
    let nextStart = String(format: "%04d-%02d-%02d", nextStartYM.year, nextStartYM.month, startDay)
    guard let end = PayPeriodCalendar.adding(days: -1, to: nextStart) else { return nil }
    return (start, end)
  }

  private static func biweeklyBounds(anchorEnd: String, blockOffset: Int)
    -> (start: String, end: String)?
  {
    guard let end = PayPeriodCalendar.adding(days: blockOffset * 14, to: anchorEnd),
      let start = PayPeriodCalendar.adding(days: -13, to: end)
    else { return nil }
    return (start, end)
  }
}

// MARK: - Pay Window

/// One pay period and the payout it belongs to. Dates are yyyy-MM-dd strings.
struct PayWindow: Equatable, Sendable {
  let start: String
  let end: String
  /// Payday before weekend and holiday adjustment. Used for tax lookups.
  let payoutDate: String

  func contains(_ dateISO: String) -> Bool {
    start <= dateISO && dateISO <= end
  }

  var payoutMonth: Int {
    PayPeriodCalendar.components(payoutDate)?.month ?? 1
  }
}

// MARK: - Payout Schedule

/// A job's pay periods together with its monthly payday.
struct PayoutSchedule: Equatable, Sendable {
  let periods: PayPeriodTimeline
  let payrollDay: Int
  let paydayHistory: [PaydayChange]

  /// The pay period in effect now.
  var period: PayPeriod { periods.current }

  func payrollDay(forWindowEnding windowEnd: String) -> Int {
    paydayHistory.first { $0.lastWindowEnd >= windowEnd }?.payrollDay ?? payrollDay
  }

  /// The pay window that a worked day belongs to. A window cut short by a pay period change is
  /// paid when its whole period would have been.
  func window(containing dateISO: String) -> PayWindow? {
    let stretch = periods.stretch(containing: dateISO)
    return stretch.period.naturalBounds(containing: dateISO).flatMap {
      window(natural: $0, in: stretch)
    }
  }

  /// Nominal payout date for a worked day. Replaces "shift month + 1".
  func payoutDate(for dateISO: String) -> String {
    window(containing: dateISO)?.payoutDate ?? dateISO
  }

  /// Windows whose nominal payday falls in the given month, earliest first.
  func windows(paidInYear year: Int, month: Int) -> [PayWindow] {
    let monthPrefix = String(format: "%04d-%02d-", year, month)
    return periods.stretches
      .flatMap { stretch in
        stretch.period.naturalBounds(possiblyPaidInYear: year, month: month)
          .compactMap { window(natural: $0, in: stretch) }
      }
      .filter { $0.payoutDate.hasPrefix(monthPrefix) }
      .sorted { $0.start < $1.start }
  }

  /// The earliest window whose nominal payday is on or after the date. Tax follows the payday,
  /// so this is the first payout a tax change from that date affects.
  func firstWindow(paidOnOrAfter dateISO: String) -> PayWindow? {
    guard var first = window(containing: dateISO) else { return nil }
    while let previous = previousWindow(before: first), previous.payoutDate >= dateISO {
      first = previous
    }
    return first
  }

  /// The window paid out just before `window`.
  func previousWindow(before window: PayWindow) -> PayWindow? {
    guard let dayBefore = PayPeriodCalendar.adding(days: -1, to: window.start) else { return nil }
    return self.window(containing: dayBefore)
  }

  /// The window paid out just after `window`.
  func nextWindow(after window: PayWindow) -> PayWindow? {
    guard let dayAfter = PayPeriodCalendar.adding(days: 1, to: window.end) else { return nil }
    return self.window(containing: dayAfter)
  }

  /// Whether a monthly period starting on `startDay` can be paid in the month it ends.
  /// Payday has to come after the period's last day, so the calendar month never can.
  static func canPayInEndMonth(startDay: Int, payrollDay: Int) -> Bool {
    startDay > 1 && payrollDay >= startDay
  }

  /// The stored offset, except that a same-month payday before the period ends moves to the
  /// next month. Otherwise work from 28 September to 27 October would be paid 10 October.
  private static func payoutMonthOffset(startDay: Int, stored: Int, payrollDay: Int) -> Int {
    canPayInEndMonth(startDay: startDay, payrollDay: payrollDay) ? stored : 1
  }

  private func window(natural: (start: String, end: String), in stretch: PayPeriodTimeline.Stretch)
    -> PayWindow?
  {
    guard let bounds = stretch.clip(natural),
      let payout = Self.payoutDate(
        period: stretch.period, periodEnd: natural.end,
        payrollDay: payrollDay(forWindowEnding: bounds.end))
    else { return nil }
    return PayWindow(start: bounds.start, end: bounds.end, payoutDate: payout)
  }

  private static func payoutDate(period: PayPeriod, periodEnd: String, payrollDay: Int) -> String? {
    switch period {
    case .monthly(let startDay, let storedOffset):
      guard let endParts = PayPeriodCalendar.components(periodEnd) else { return nil }
      var payoutYM = (year: endParts.year, month: endParts.month)
      let offset = payoutMonthOffset(
        startDay: startDay, stored: storedOffset, payrollDay: payrollDay)
      for _ in 0..<offset {
        payoutYM = PayPeriodCalendar.nextYearMonth(from: payoutYM)
      }
      let day = min(
        max(payrollDay, 1),
        PayPeriodCalendar.daysInMonth(year: payoutYM.year, month: payoutYM.month))
      return String(format: "%04d-%02d-%02d", payoutYM.year, payoutYM.month, day)

    case .biweekly(_, let delay):
      return PayPeriodCalendar.adding(days: delay, to: periodEnd)
    }
  }
}

// MARK: - Day Arithmetic

/// Day arithmetic on yyyy-MM-dd strings in UTC, so DST changes never shift a day.
enum PayPeriodCalendar {
  private static let calendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
    return calendar
  }()

  static func previousYearMonth(from value: (year: Int, month: Int)) -> (year: Int, month: Int) {
    value.month == 1 ? (value.year - 1, 12) : (value.year, value.month - 1)
  }

  static func nextYearMonth(from value: (year: Int, month: Int)) -> (year: Int, month: Int) {
    value.month == 12 ? (value.year + 1, 1) : (value.year, value.month + 1)
  }

  static func daysInMonth(year: Int, month: Int) -> Int {
    guard let first = calendar.date(from: DateComponents(year: year, month: month, day: 1)) else {
      return 31
    }
    return calendar.range(of: .day, in: .month, for: first)?.count ?? 31
  }

  static func date(_ iso: String) -> Date? {
    guard let parts = components(iso) else { return nil }
    return calendar.date(from: DateComponents(year: parts.year, month: parts.month, day: parts.day))
  }

  struct DayParts {
    let year: Int
    let month: Int
    let day: Int
  }

  static func components(_ iso: String) -> DayParts? {
    let parts = iso.prefix(10).split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else {
      return nil
    }
    return DayParts(year: parts[0], month: parts[1], day: parts[2])
  }

  static func adding(days: Int, to iso: String) -> String? {
    guard let base = date(iso), let result = calendar.date(byAdding: .day, value: days, to: base)
    else {
      return nil
    }
    let parts = calendar.dateComponents([.year, .month, .day], from: result)
    guard let year = parts.year, let month = parts.month, let day = parts.day else { return nil }
    return String(format: "%04d-%02d-%02d", year, month, day)
  }

  static func daysBetween(_ fromISO: String, _ toISO: String) -> Int? {
    guard let from = date(fromISO), let to = date(toISO) else { return nil }
    return calendar.dateComponents([.day], from: from, to: to).day
  }
}
