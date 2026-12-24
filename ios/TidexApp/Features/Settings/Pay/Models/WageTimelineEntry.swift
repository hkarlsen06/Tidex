import Foundation

// MARK: - Wage Timeline Entry

struct WageTimelineEntry: Identifiable {
  let id: String
  let snapshot: WageSnapshot
  let type: EntryType
  let title: String
  let dateRange: String
  let endDate: String?
  let changes: [WageChange]

  var wageChange: String? {
    changes.first { $0.type == .wage }?.description
  }

  var otherChanges: [String] {
    changes.filter { $0.type != .wage }.map(\.description)
  }

  /// Type of timeline entry based on temporal position
  enum EntryType {
    case future  // from_date is in the future
    case current  // from_date is in the past and this is the most recent
    case past  // from_date is in the past but superseded by a newer snapshot
  }
}

// MARK: - Wage Change

/// Describes a change between consecutive snapshots
struct WageChange {
  let description: String
  let type: ChangeType

  enum ChangeType {
    case wage
    case tariffLevel
    case tax
    case breaks
    case supplements
    case overtime
  }
}

// MARK: - Timeline Processing

/// Processes raw snapshots into timeline entries with change detection
enum WageTimelineProcessor {

  /// Process snapshots into timeline entries for display
  /// - Parameters:
  ///   - snapshots: Raw snapshots ordered by from_date DESC (most recent first)
  ///   - locale: Locale for date formatting
  /// - Returns: Timeline entries ready for display
  static func processSnapshots(
    _ snapshots: [WageSnapshot],
    locale: Locale,
    currency: String,
    today: Date = Date()
  ) -> [WageTimelineEntry] {
    guard !snapshots.isEmpty else { return [] }

    let snapshots = snapshots.sorted { ($0.from_date ?? "") > ($1.from_date ?? "") }
    let today = today.toISODateString()
    var entries: [WageTimelineEntry] = []

    // Find the current entry (first snapshot where from_date <= today or baseline)
    var foundCurrent = false

    for (index, snapshot) in snapshots.enumerated() {
      let previousSnapshot = index > 0 ? snapshots[index - 1] : nil
      let nextSnapshot = index < snapshots.count - 1 ? snapshots[index + 1] : nil

      let entryType = entryType(for: snapshot, today: today, foundCurrent: &foundCurrent)

      // Calculate end date (previous snapshot's from_date - 1 day)
      let endDate = calculateEndDate(for: snapshot, previousSnapshot: previousSnapshot)

      // Format date range
      let dateRange = formatDateRange(
        fromDate: snapshot.from_date,
        endDate: endDate,
        locale: locale
      )

      // Detect changes from the next snapshot (chronologically earlier)
      let changes = detectChanges(
        current: snapshot,
        previous: nextSnapshot,
        currency: currency
      )

      entries.append(
        WageTimelineEntry(
          id: snapshot.id,
          snapshot: snapshot,
          type: entryType,
          title: title(of: snapshot, locale: locale),
          dateRange: dateRange,
          endDate: endDate,
          changes: changes
        ))
    }

    return entries
  }

  static func title(of snapshot: WageSnapshot, locale: Locale) -> String {
    snapshot.from_date.map {
      String(localized: .settingsPayPeriodFrom(formatDate($0, locale: locale)))
    } ?? String(localized: .settingsPayHistoryStartingPay)
  }

  /// The last day `snapshot` applies to, the day before the next entry starts.
  static func endDate(of snapshot: WageSnapshot, in snapshots: [WageSnapshot]) -> String? {
    snapshots.compactMap(\.from_date)
      .filter { from in snapshot.from_date.map { from > $0 } ?? true }
      .min()
      .flatMap { PayPeriodCalendar.adding(days: -1, to: $0) }
  }

  /// When `item` has had the value it has on `snapshot`: from the first of the entries in a row
  /// that agree on it to the day before the next entry that changes it. A tax change on
  /// 1 January doesn't end the supplements that carry on unchanged.
  static func dateRange(
    of item: PayChangeItem, at snapshot: WageSnapshot, in snapshots: [WageSnapshot],
    locale: Locale
  ) -> String {
    let ordered = snapshots.sorted { ($0.from_date ?? "") < ($1.from_date ?? "") }
    guard let index = ordered.firstIndex(where: { $0.id == snapshot.id }) else {
      return formatDateRange(
        fromDate: snapshot.from_date, endDate: endDate(of: snapshot, in: snapshots),
        locale: locale)
    }
    var first = index
    while first > 0, sameSetting(item, ordered[first - 1], ordered[first]) { first -= 1 }
    var last = index
    while last < ordered.count - 1, sameSetting(item, ordered[last], ordered[last + 1]) {
      last += 1
    }
    let end =
      last < ordered.count - 1
      ? ordered[last + 1].from_date.flatMap { PayPeriodCalendar.adding(days: -1, to: $0) } : nil
    return formatDateRange(fromDate: ordered[first].from_date, endDate: end, locale: locale)
  }

  private static func sameSetting(_ item: PayChangeItem, _ lhs: WageSnapshot, _ rhs: WageSnapshot)
    -> Bool
  {
    switch item {
    case .wage, .payGrade:
      return lhs.hourly_wage == rhs.hourly_wage && lhs.wage_level == rhs.wage_level
        && lhs.wage_addition == rhs.wage_addition && lhs.tariff_type_id == rhs.tariff_type_id
    case .supplements:
      return lhs.supplements == rhs.supplements
    case .overtime:
      return lhs.overtime == rhs.overtime
    case .breaks:
      return lhs.effectiveBreakEnabled == rhs.effectiveBreakEnabled
        && lhs.breakMethod == rhs.breakMethod
        && lhs.effectiveBreakThresholdHours == rhs.effectiveBreakThresholdHours
        && lhs.effectiveBreakDeductionMinutes == rhs.effectiveBreakDeductionMinutes
        && lhs.break_offset_minutes == rhs.break_offset_minutes
    case .tax:
      return lhs.effectiveTaxEnabled == rhs.effectiveTaxEnabled
        && lhs.effectiveTaxPercentage == rhs.effectiveTaxPercentage
    case .payday, .payPeriod:
      return false
    }
  }

  // MARK: - Private Helpers

  /// Determine the entry type, marking the first non-future snapshot as current
  private static func entryType(
    for snapshot: WageSnapshot,
    today: String,
    foundCurrent: inout Bool
  ) -> WageTimelineEntry.EntryType {
    let entryType: WageTimelineEntry.EntryType
    if let fromDate = snapshot.from_date {
      if fromDate > today {
        entryType = .future
      } else if !foundCurrent {
        entryType = .current
        foundCurrent = true
      } else {
        entryType = .past
      }
    } else {
      // Baseline (nil from_date)
      entryType = foundCurrent ? .past : .current
      if entryType == .current {
        foundCurrent = true
      }
    }
    return entryType
  }

  /// Calculate the end date for a snapshot (one day before the next snapshot starts)
  private static func calculateEndDate(
    for _: WageSnapshot,
    previousSnapshot: WageSnapshot?
  ) -> String? {
    guard let previousFromDate = previousSnapshot?.from_date else { return nil }

    // Parse the date and subtract one day
    guard let date = Date.fromISODateString(previousFromDate),
      let oneDayBefore = Calendar.gregorianCurrent.date(byAdding: .day, value: -1, to: date)
    else {
      return nil
    }

    return oneDayBefore.toISODateString()
  }

  /// Format date range for display
  private static func formatDateRange(
    fromDate: String?,
    endDate: String?,
    locale: Locale
  ) -> String {
    guard let fromDate else {
      if let endDate {
        return String(localized: .settingsPayPeriodThrough(formatDate(endDate, locale: locale)))
      }
      return String(localized: .settingsPayPeriodAllShifts)
    }

    let formattedFrom = formatDate(fromDate, locale: locale)

    if let endDate {
      let formattedEnd = formatDate(endDate, locale: locale)
      return "\(formattedFrom) – \(formattedEnd)"
    }
    return String(localized: .settingsPayPeriodFrom(formattedFrom))
  }

  /// Format a single date, hiding year if it's the current year
  static func formatDate(_ isoDate: String, locale: Locale) -> String {
    guard let date = Date.fromISODateString(isoDate) else { return isoDate }

    let calendar = Calendar.gregorianCurrent
    let isCurrentYear =
      calendar.component(.year, from: date) == calendar.component(.year, from: Date())

    let displayFormatter = DateFormatter()
    displayFormatter.locale = locale

    // Use locale-appropriate date format
    if isCurrentYear {
      displayFormatter.setLocalizedDateFormatFromTemplate("d MMM")
    } else {
      displayFormatter.setLocalizedDateFormatFromTemplate("d MMM yyyy")
    }

    return displayFormatter.string(from: date)
  }

  /// Detect what changed between two consecutive snapshots
  private static func detectChanges(  // swiftlint:disable:this cyclomatic_complexity function_body_length
    current: WageSnapshot,
    previous: WageSnapshot?,
    currency: String
  ) -> [WageChange] {
    guard let previous else { return [] }  // swiftlint:disable:this conditional_returns_on_newline

    var changes: [WageChange] = []

    // Wage change
    if current.hourly_wage != previous.hourly_wage {
      let oldWage = CurrencyConfig.formatPlain(previous.hourly_wage, includeDecimals: true)
      let newWage = CurrencyConfig.formatPlain(current.hourly_wage, includeDecimals: true)

      changes.append(
        WageChange(
          description:
            "\(formatHourlyAmount(oldWage, currency: currency)) \u{2192} \(formatHourlyAmount(newWage, currency: currency))",
          type: .wage
        ))
    }

    // Tariff level change
    if current.wage_level != previous.wage_level {
      if current.wage_level == nil, previous.wage_level != nil {
        changes.append(
          WageChange(
            description: String(localized: .timelineSwitchedToCustom),
            type: .tariffLevel
          ))
      } else if current.wage_level != nil, previous.wage_level == nil {
        changes.append(
          WageChange(
            description: String(localized: .timelineSwitchedToTariff),
            type: .tariffLevel
          ))
      } else if let currentLevel = current.wage_level, let previousLevel = previous.wage_level {
        changes.append(
          WageChange(
            description: String(
              localized: .timelineLevelChange(Int32(previousLevel), Int32(currentLevel))),
            type: .tariffLevel
          ))
      }
    }

    // Tax change
    if current.effectiveTaxEnabled != previous.effectiveTaxEnabled {
      changes.append(
        WageChange(
          description: current.effectiveTaxEnabled
            ? String(localized: .timelineTaxEnabled)
            : String(localized: .timelineTaxDisabled),
          type: .tax
        ))
    } else if current.effectiveTaxEnabled,
      current.effectiveTaxPercentage != previous.effectiveTaxPercentage
    {
      changes.append(
        WageChange(
          description: String(
            localized: .timelineTaxChange(
              Self.taxPercentage(previous.effectiveTaxPercentage),
              Self.taxPercentage(current.effectiveTaxPercentage))),
          type: .tax
        ))
    }

    // Break change
    if current.effectiveBreakEnabled != previous.effectiveBreakEnabled {
      changes.append(
        WageChange(
          description: current.effectiveBreakEnabled
            ? String(localized: .timelineBreakEnabled)
            : String(localized: .timelineBreakDisabled),
          type: .breaks
        ))
    } else if current.effectiveBreakEnabled,
      current.breakMethod != previous.breakMethod
        || current.effectiveBreakThresholdHours != previous.effectiveBreakThresholdHours
        || current.effectiveBreakDeductionMinutes != previous.effectiveBreakDeductionMinutes
        || current.breakMethod == .fixedOffset
          && current.break_offset_minutes != previous.break_offset_minutes
    {
      changes.append(
        WageChange(
          description: String(localized: .timelineBreakSettingsChanged),
          type: .breaks
        ))
    }

    // Supplements change
    let diff =
      SupplementRate.rows(current.supplements.rules).count
      - SupplementRate.rows(previous.supplements.rules).count
    if diff != 0 {
      if diff > 0 {
        changes.append(
          WageChange(
            description: String(localized: .timelineSupplementsAdded(Int32(diff))),
            type: .supplements
          ))
      } else {
        changes.append(
          WageChange(
            description: String(localized: .timelineSupplementsRemoved(Int32(abs(diff)))),
            type: .supplements
          ))
      }
    } else if current.supplements != previous.supplements {
      changes.append(
        WageChange(
          description: String(localized: .timelineSupplementsChanged), type: .supplements
        ))
    }

    if current.overtime != previous.overtime {
      changes.append(
        WageChange(
          description: String(localized: .timelineOvertimeChanged), type: .overtime
        ))
    }

    if current.tariff_type_id != previous.tariff_type_id,
      current.wage_level != nil, previous.wage_level != nil
    {
      changes.append(
        WageChange(
          description: String(localized: .timelineTariffChanged), type: .tariffLevel
        ))
    }

    return changes
  }

  /// A tax rate as it was entered: 22 %, or 22.5 % when it has a fraction.
  private static func taxPercentage(_ value: Double) -> String {
    (value / 100).formatted(.percent.precision(.fractionLength(0...2)).locale(Locale.appLocale))
  }

  private static func formatHourlyAmount(_ amount: String, currency: String) -> String {
    let currencyConfig = CurrencyConfig.get(currency)
    let perHour = String(localized: .commonPerHourShort)

    switch currencyConfig.display {
    case .prefix:
      return "\(currency)\(amount)\(perHour)"

    case .suffix:
      return "\(amount) \(currency)\(perHour)"
    }
  }
}
