// swiftlint:disable file_length
// Widget files require multiple size-specific views that cannot be easily split
import SwiftUI
import WidgetKit

// MARK: - Widget Entry

struct TotalCardWidgetEntry: TimelineEntry {
  private static let placeholderGross: Double = 15_000
  private static let placeholderNet: Double = 12_500
  private static let placeholderCompletedGross: Double = 9_000
  private static let placeholderCompletedNet: Double = 7_500

  let date: Date

  // Display values
  let gross: Double
  let net: Double?
  let completedGross: Double
  let completedNet: Double?
  let shiftCount: Int
  let plannedCount: Int
  let totalHours: Double
  let percentageChange: Double?
  let taxEnabled: Bool

  // Formatting
  let currencySymbol: String
  let yearMonth: String

  // State
  let hasData: Bool

  /// Deep link URL to open dashboard
  var deepLinkURL: URL? {
    URL(string: "tidex://dashboard")
  }

  // MARK: - Display values

  /// Main display value (projected total)
  var mainDisplayValue: Double {
    taxEnabled ? (net ?? gross) : gross
  }

  /// Earned to date value (completed shifts only)
  var earnedToDateValue: Double {
    taxEnabled ? (completedNet ?? completedGross) : completedGross
  }

  /// Whether there are future shifts
  var hasFutureShifts: Bool {
    plannedCount > 0 && mainDisplayValue != earnedToDateValue
  }

  var hasAmount: Bool {
    hasData && !currencySymbol.isEmpty
  }

  /// Whether there's a meaningful percentage change
  var hasChange: Bool {
    (percentageChange ?? 0).rounded() != 0
  }

  /// Whether the change is positive
  var isPositive: Bool {
    (percentageChange ?? 0) >= 0
  }

  var formattedPercentage: String? {
    guard hasAmount, let percentageChange else { return nil }
    return (abs(percentageChange) / 100).formatted(.percent.precision(.fractionLength(0)))
  }

  // MARK: - Factory Methods

  internal static func placeholder() -> Self {
    Self(
      date: Date(),
      gross: placeholderGross,
      net: placeholderNet,
      completedGross: placeholderCompletedGross,
      completedNet: placeholderCompletedNet,
      shiftCount: 8,
      plannedCount: 3,
      totalHours: 64,
      percentageChange: 12,
      taxEnabled: true,
      currencySymbol: "kr",
      yearMonth: "2026-02",
      hasData: true
    )
  }

  internal static func empty(currency: String = "kr") -> Self {
    Self(
      date: Date(),
      gross: 0,
      net: nil,
      completedGross: 0,
      completedNet: nil,
      shiftCount: 0,
      plannedCount: 0,
      totalHours: 0,
      percentageChange: nil,
      taxEnabled: false,
      currencySymbol: currency,
      yearMonth: "",
      hasData: false
    )
  }
}

// MARK: - Timeline Provider

struct TotalCardWidgetProvider: TimelineProvider {
  internal func placeholder(in _: Context) -> TotalCardWidgetEntry {
    TotalCardWidgetEntry.placeholder()
  }

  internal func getSnapshot(in _: Context, completion: (TotalCardWidgetEntry) -> Void) {
    completion(TotalCardWidgetEntry.placeholder())
  }

  internal func getTimeline(in _: Context, completion: (Timeline<TotalCardWidgetEntry>) -> Void) {
    let entry = createEntry()

    // The card is month-scoped and only changes when the app calls WidgetCenter reloads,
    // so refreshing before the next month starts just re-renders the same data.
    let calendar = Calendar.gregorianCurrent
    let startOfMonth = calendar.dateInterval(of: .month, for: Date())?.start ?? Date()
    let startOfNextMonth =
      calendar.date(byAdding: .month, value: 1, to: startOfMonth) ?? Date()
    let timeline = Timeline(entries: [entry], policy: .after(startOfNextMonth))
    completion(timeline)
  }

  private func createEntry() -> TotalCardWidgetEntry {
    guard let userDefaults = WidgetAppGroup.sharedUserDefaults(),
      let totalsJson = userDefaults.string(forKey: WidgetAppGroup.monthlyTotalsKey),
      let data = totalsJson.data(using: .utf8)
    else {
      let currency =
        WidgetAppGroup.sharedUserDefaults()?.string(forKey: WidgetAppGroup.currencyKey)
        ?? "kr"
      return TotalCardWidgetEntry.empty(currency: currency)
    }

    do {
      let decoder = JSONDecoder()
      decoder.dateDecodingStrategy = .iso8601
      let totals = try decoder.decode(StoredMonthlyTotals.self, from: data)

      // Totals saved last month would show the wrong month's earnings once the month changes.
      guard Calendar.gregorianCurrent.isDate(totals.updatedAt, equalTo: .now, toGranularity: .month)
      else {
        return TotalCardWidgetEntry.empty(currency: totals.currencySymbol)
      }

      // Show cached data for this month even if slightly stale, rather than a skeleton
      return TotalCardWidgetEntry(
        date: Date(),
        gross: totals.gross,
        net: totals.net,
        completedGross: totals.completedGross,
        completedNet: totals.completedNet,
        shiftCount: totals.shiftCount,
        plannedCount: totals.plannedCount,
        totalHours: totals.totalHours,
        percentageChange: totals.percentageChange,
        taxEnabled: totals.taxEnabled,
        currencySymbol: totals.currencySymbol,
        yearMonth: totals.yearMonth,
        hasData: true
      )
    } catch {
      let currency =
        WidgetAppGroup.sharedUserDefaults()?.string(forKey: WidgetAppGroup.currencyKey)
        ?? "kr"
      return TotalCardWidgetEntry.empty(currency: currency)
    }
  }
}

// MARK: - Widget View

struct TotalCardWidgetView: View {
  let entry: TotalCardWidgetEntry
  @Environment(\.widgetRenderingMode) var renderingMode

  // MARK: - Colors (matching TotalCard.swift)

  private var tidexBlue: Color { WidgetPalette.blueText }
  private var tidexTextSecondary: Color { WidgetPalette.textSecondary }
  private var tidexTextMuted: Color { WidgetPalette.textMuted }
  private var tidexWidgetBackground: Color { WidgetPalette.background }

  /// Adaptive colors for widget rendering modes
  private var accentColor: Color {
    switch renderingMode {
    case .accented:
      return .primary

    default:
      return tidexBlue
    }
  }

  private var secondaryTextColor: Color {
    switch renderingMode {
    case .accented, .vibrant:
      return .secondary

    default:
      return tidexTextSecondary
    }
  }

  private var mutedTextColor: Color {
    switch renderingMode {
    case .accented, .vibrant:
      return .secondary

    default:
      return tidexTextMuted
    }
  }

  private var backgroundColor: Color {
    switch renderingMode {
    case .accented:
      return .clear

    case .vibrant:
      return Color.black.opacity(0.4)

    default:
      return tidexWidgetBackground
    }
  }

  // MARK: - Localization (matching TotalCard.swift)

  private var earnedToDateLabel: String {
    String(localized: .widgetToDate)
  }

  private var beforeTaxLabel: String {
    String(localized: .widgetBeforeTax)
  }

  // MARK: - Subtitle

  private var subtitleText: String? {
    guard entry.hasData else { return nil }
    guard entry.hasAmount else { return String(localized: .widgetShiftsCount(entry.shiftCount)) }

    // Has future shifts AND real earned amount
    let hasRealEarned = entry.hasFutureShifts && entry.earnedToDateValue > 0
    if hasRealEarned {
      return "\(formatCurrency(entry.earnedToDateValue)) \(earnedToDateLabel)"
    }

    // Show gross before tax when tax is enabled
    let hasGross =
      !entry.hasFutureShifts && entry.taxEnabled
      && entry.gross > 0 && entry.gross != entry.mainDisplayValue
    if hasGross {
      return "\(formatCurrency(entry.gross)) \(beforeTaxLabel)"
    }

    // Future shifts but no real earnings yet
    let showPlanned = entry.hasFutureShifts && !hasRealEarned && entry.plannedCount > 0
    if showPlanned {
      return String(localized: .widgetShiftsPlannedCount(entry.plannedCount))
    }

    return String(
      localized: entry.shiftCount > 0 ? .widgetShiftsCount(entry.shiftCount) : .widgetNoShifts)
  }

  // MARK: - Body

  var body: some View {
    ZStack {
      backgroundColor
      HStack(spacing: 12) {
        leftColumn.frame(maxWidth: .infinity)
        if entry.hasData {
          Rectangle()
            .fill(separatorColor)
            .frame(width: 1)
            .padding(.vertical, 12)

          rightColumn.frame(width: 98, alignment: .leading)
        }
      }
      .monospacedDigit()
      .padding(.horizontal, 16)
      .padding(.vertical, 8)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(verbatim: accessibilitySummary))
  }

  /// One spoken summary of the amount, the change and the stats, so a lone "5" or "64" has a label.
  private var accessibilitySummary: String {
    let title = String(localized: .widgetNameMonthlyTotal)
    guard entry.hasData else { return title }

    var change: String?
    if let percent = entry.formattedPercentage {
      if entry.hasChange {
        change = String(
          localized: entry.isPositive
            ? .widgetAccessibilityUp(percent) : .widgetAccessibilityDown(percent))
      } else {
        change = percent
      }
    }
    let subtitle = subtitleText
    let shifts = String(localized: .widgetShiftsCount(entry.shiftCount))
    // "9 shifts planned" already says how many shifts there are when every one is planned.
    let allPlanned = String(localized: .widgetShiftsPlannedCount(entry.shiftCount))
    let done = "\(entry.shiftCount - entry.plannedCount) \(String(localized: .widgetDone))"
    let hours = "\(formattedHours) \(String(localized: .widgetHours))"
    return WidgetAccessibility.join([
      title, entry.hasAmount ? formatCurrency(entry.mainDisplayValue) : nil, change,
      subtitle, entry.shiftCount == 0 || [shifts, allPlanned].contains(subtitle) ? nil : shifts,
      done, hours,
    ])
  }

  private var leftColumn: some View {
    VStack(spacing: 4) {
      percentageIndicator
      Text(verbatim: entry.hasAmount ? formatCurrency(entry.mainDisplayValue) : "—")
        .font(.system(size: 56, weight: .semibold))
        .foregroundStyle(entry.hasAmount ? accentColor : mutedTextColor)
        .lineLimit(1)
        .minimumScaleFactor(0.32)

      if let subtitleText {
        Text(subtitleText)
          .font(.system(size: 15))
          .foregroundStyle(secondaryTextColor)
          .lineLimit(2)
          .minimumScaleFactor(0.75)
      }
    }
    .multilineTextAlignment(.center)
  }

  private var rightColumn: some View {
    VStack(alignment: .leading, spacing: 8) {
      statRow(
        icon: "calendar",
        value: entry.shiftCount.formatted(),
        label: String(localized: .widgetShifts)
      )
      statRow(
        icon: "checkmark.circle",
        value: (entry.shiftCount - entry.plannedCount).formatted(),
        label: String(localized: .widgetDone)
      )
      statRow(
        icon: "clock",
        value: formattedHours,
        label: String(localized: .widgetHours)
      )
    }
  }

  /// Total hours in the user's locale with up to two decimals (e.g., "64" or "37,5")
  private var formattedHours: String {
    entry.totalHours.formatted(.number.precision(.fractionLength(0...2)))
  }

  private func statRow(icon: String, value: String, label: String) -> some View {
    HStack(spacing: 8) {
      Image(systemName: icon)
        .font(.system(size: 20, weight: .medium))
        .foregroundStyle(accentColor)
        .frame(width: 22)
        .accessibilityHidden(true)

      VStack(alignment: .leading, spacing: 0) {
        Text(value)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(primaryTextColor)
        Text(label)
          .font(.system(size: 11, weight: .medium))
          .foregroundStyle(secondaryTextColor)
      }
      .lineLimit(1)
      .minimumScaleFactor(0.72)
    }
  }

  private var separatorColor: Color {
    switch renderingMode {
    case .accented, .vibrant:
      return .secondary.opacity(0.3)

    default:
      return mutedTextColor.opacity(0.3)
    }
  }

  private var primaryTextColor: Color {
    switch renderingMode {
    case .accented, .vibrant:
      return .primary

    default:
      return WidgetPalette.textPrimary
    }
  }

  @ViewBuilder
  private var percentageIndicator: some View {
    if let percentage = entry.formattedPercentage {
      HStack(spacing: 4) {
        if entry.hasChange {
          Image(systemName: entry.isPositive ? "arrow.up" : "arrow.down")
            .font(.system(size: 16, weight: .semibold))
            .accessibilityHidden(true)
        }
        Text(percentage)
          .font(.system(size: 18, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.7)
      }
      .foregroundStyle(entry.hasChange && entry.isPositive ? accentColor : secondaryTextColor)
    } else {
      Text(.widgetNameMonthlyTotal)
        .font(.system(size: 15, weight: .medium))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .foregroundStyle(secondaryTextColor)
    }
  }

  // MARK: - Formatting

  private func formatCurrency(_ amount: Double) -> String {
    WidgetCurrencyFormatter.format(amount, currency: entry.currencySymbol)
  }
}

// MARK: - Widget Configuration

struct TotalCardWidget: Widget {
  let kind: String = "TotalCardWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: TotalCardWidgetProvider()) { entry in
      TotalCardWidgetView(entry: entry)
        .widgetURL(entry.deepLinkURL)
        .containerBackground(for: .widget) {
          Color.clear
        }
    }
    .configurationDisplayName(String(localized: .widgetNameMonthlyTotal))
    .description(String(localized: .widgetDescMonthlyTotal))
    .supportedFamilies([.systemMedium])
    .contentMarginsDisabled()
  }
}

// MARK: - Preview

#if DEBUG
  #Preview(as: .systemMedium) {
    TotalCardWidget()
  } timeline: {
    for entry in TotalCardWidgetEntry.previewEntries {
      entry
    }
  }

  extension TotalCardWidgetEntry {
    fileprivate static var previewEntries: [TotalCardWidgetEntry] {
      [
        // Case 1: Has future shifts AND real earned amount → "7 500 kr hittil"
        TotalCardWidgetEntry(
          date: Date(),
          gross: 15_000,
          net: 12_500,
          completedGross: 9_000,
          completedNet: 7_500,
          shiftCount: 8,
          plannedCount: 3,
          totalHours: 64,
          percentageChange: 15,
          taxEnabled: true,
          currencySymbol: "kr",
          yearMonth: "2026-02",
          hasData: true
        ),
        // Case 2: No future shifts, tax enabled → "12 000 kr før skatt"
        TotalCardWidgetEntry(
          date: Date(),
          gross: 12_000,
          net: 10_000,
          completedGross: 12_000,
          completedNet: 10_000,
          shiftCount: 5,
          plannedCount: 0,
          totalHours: 40,
          percentageChange: -8,
          taxEnabled: true,
          currencySymbol: "kr",
          yearMonth: "2026-02",
          hasData: true
        ),
        // Case 3: No future shifts, no tax → "5 vakter"
        TotalCardWidgetEntry(
          date: Date(),
          gross: 12_000,
          net: nil,
          completedGross: 12_000,
          completedNet: nil,
          shiftCount: 5,
          plannedCount: 0,
          totalHours: 40,
          percentageChange: -8,
          taxEnabled: false,
          currencySymbol: "kr",
          yearMonth: "2026-02",
          hasData: true
        ),
        // Case 4: Future shifts, no earnings yet → "3 vakter planlagt"
        TotalCardWidgetEntry(
          date: Date(),
          gross: 5_000,
          net: nil,
          completedGross: 0,
          completedNet: nil,
          shiftCount: 3,
          plannedCount: 3,
          totalHours: 24,
          percentageChange: nil,
          taxEnabled: false,
          currencySymbol: "kr",
          yearMonth: "2026-02",
          hasData: true
        ),
        TotalCardWidgetEntry(
          date: Date(), gross: 0, net: nil, completedGross: 0, completedNet: nil, shiftCount: 0,
          plannedCount: 0, totalHours: 0, percentageChange: 0, taxEnabled: false,
          currencySymbol: "kr", yearMonth: "2026-02", hasData: true
        ),
        TotalCardWidgetEntry.empty(),
      ]
    }
  }
#endif
// swiftlint:enable file_length
