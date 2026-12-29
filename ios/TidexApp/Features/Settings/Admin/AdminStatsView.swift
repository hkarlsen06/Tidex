import SwiftUI

/// How people use Tidex. One period runs the whole page, each section says who and when it counts,
/// and every number opens the people behind it.
struct AdminStatsView: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var period = AdminStats.Period.month
  @State private var stats: AdminStats?
  @State private var loadedPeriod: AdminStats.Period?
  @State private var loadFailed = false
  @State private var errorMessage: String?
  @State private var openStat: AdminStatLink?

  var body: some View {
    List {
      Section {
        Picker("Period", selection: $period) {
          ForEach(AdminStats.Period.allCases) { Text(verbatim: $0.title).tag($0) }
        }
        .modifier(AdminFilterPickerStyle())
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
      }
      if let stats {
        AdminStatsSections(stats: stats, period: loadedPeriod ?? period) { openStat = $0 }
      } else {
        AdminLoadPlaceholder(failed: loadFailed, retry: load)
          .listRowInsets(EdgeInsets())
          .listRowBackground(Color.clear)
      }
    }
    // The last page stays up, dimmed, while another period loads.
    .opacity(stats == nil || loadedPeriod == period ? 1 : 0.5)
    .tidexListBackground()
    .navigationTitle("Stats")
    .navigationBarTitleDisplayMode(.inline)
    .navigationDestination(item: $openStat) { AdminStatDetailView(link: $0) }
    .refreshable { await load() }
    .task(id: period) {
      // Coming back from a stat runs this again. Pull to refresh reloads the same period.
      if loadedPeriod != period { await load() }
    }
    .adminErrorAlert($errorMessage)
  }

  private func load() async {
    let requested = period
    do {
      let result = try await AdminAPI.stats(period: requested)
      guard requested == period, !Task.isCancelled else { return }
      MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
        stats = result
        loadedPeriod = requested
      }
      loadFailed = false
    } catch {
      guard requested == period, !Task.isCancelled else { return }
      loadFailed = true
      errorMessage = error.localizedDescription
      // The numbers on screen are still the last period's, so the picker goes back to it.
      if let loadedPeriod { period = loadedPeriod }
    }
  }
}

/// The page's sections as list sections. A modifier on them as a whole, such as a navigation
/// destination, would make the list draw them all as one row, so those go on the list.
struct AdminStatsSections: View {
  let stats: AdminStats
  let period: AdminStats.Period
  let open: (AdminStatLink) -> Void

  var body: some View {
    ForEach(stats.sections) { section in
      Section {
        ForEach(Array(section.items.enumerated()), id: \.offset) { _, item in
          AdminStatsItem(item: item, period: period) {
            open(AdminStatLink(key: $0, period: period))
          }
        }
        .listRowBackground(Color.tidexSurfacePrimary)
      } header: {
        AdminStatsHeading(title: section.title, base: section.base)
      } footer: {
        if section.id == stats.sections.last?.id {
          Text(verbatim: "Your own account is not counted anywhere on this page.")
        }
      }
    }
  }
}

/// One stat to open, counted over one period.
struct AdminStatLink: Hashable {
  let key: String
  let period: AdminStats.Period
}

/// What a group is about, and under it who and when it counts.
private struct AdminStatsHeading: View {
  let title: String
  let base: String

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      Text(verbatim: title)
        .font(.tidexTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .accessibilityAddTraits(.isHeader)
      Text(verbatim: base)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .textCase(nil)
    .fixedSize(horizontal: false, vertical: true)
    .padding(.bottom, Spacing.xxs)
  }
}

private struct AdminStatsItem: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let item: AdminStats.Item
  let period: AdminStats.Period
  let open: (String) -> Void

  var body: some View {
    switch item {
    case .metrics(let metrics):
      AdminStatsMetrics(metrics: metrics, open: open)

    case .alerts(let alerts):
      if alerts.isEmpty {
        Label {
          Text(verbatim: "Nothing to look at")
        } icon: {
          Image(systemName: "checkmark.circle").foregroundStyle(Color.tidexSuccess)
        }
      }
      ForEach(alerts) { alert in
        link(alert.key) { AdminStatsAlertRow(alert: alert) }
      }

    case .bars(let title, let bars):
      AdminStatsBars(title: title, note: nil, bars: bars, period: period)

    case .columns(let title, let note, let columns):
      if dynamicTypeSize >= .xLarge {
        AdminStatsBars(title: title, note: note, bars: columns.asBars, period: period)
      } else {
        AdminStatsColumns(title: title, note: note, columns: columns, open: open)
      }

    case .answers(let answers):
      ForEach(answers) { answer in
        link(answer.key) {
          TidexValueRow {
            Text(verbatim: answer.label).foregroundStyle(Color.tidexTextPrimary)
          } value: {
            Text(verbatim: "\(answer.value) · \(answer.share)")
              .foregroundStyle(Color.tidexTextSecondary)
          }
        }
      }

    case .unknown:
      EmptyView()
    }
  }

  private func link(_ key: String, @ViewBuilder label: () -> some View) -> some View {
    NavigationLink {
      AdminStatDetailView(link: AdminStatLink(key: key, period: period))
    } label: {
      label()
    }
  }
}

extension [AdminStats.Column] {
  /// The same numbers as rows, for text sizes that don't fit side by side.
  fileprivate var asBars: [AdminStats.Bar] {
    let top = Double(Swift.max(map(\.value).max() ?? 0, 1))
    return map {
      AdminStats.Bar(key: $0.key, label: $0.label, text: $0.text, share: Double($0.value) / top)
    }
  }
}

private struct AdminStatsAlertRow: View {
  let alert: AdminStats.Alert

  var body: some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: "exclamationmark.triangle.fill")
        .foregroundStyle(Color.tidexWarning)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(verbatim: alert.title)
          .foregroundStyle(Color.tidexTextPrimary)
        Text(verbatim: alert.detail)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
      Text(verbatim: alert.value)
        .font(.tidexTitle2)
        .monospacedDigit()
        .foregroundStyle(Color.tidexTextPrimary)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Headline numbers, two or three to a row, one to a row at accessibility text sizes.
private struct AdminStatsMetrics: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let metrics: [AdminStats.Metric]
  let open: (String) -> Void

  private var columnCount: Int {
    if dynamicTypeSize.isAccessibilitySize { return 1 }
    return metrics.count == 3 && dynamicTypeSize < .xLarge ? 3 : 2
  }

  var body: some View {
    LazyVGrid(
      columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.xs), count: columnCount),
      spacing: Spacing.xs
    ) {
      ForEach(metrics) { metric in
        Button {
          open(metric.key)
        } label: {
          AdminStatsMetricTile(metric: metric)
        }
        .buttonStyle(TidexPressStyle())
      }
    }
    .listRowInsets(EdgeInsets())
    .listRowBackground(Color.clear)
    .listRowSeparator(.hidden)
  }
}

private struct AdminStatsMetricTile: View {
  let metric: AdminStats.Metric

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      Text(verbatim: metric.label)
        .font(.tidexCaptionRegular)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.leading)
      Text(verbatim: metric.value)
        .font(.tidexLargeTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .minimumScaleFactor(0.7)
        .lineLimit(1)
      if let change = metric.change {
        changeLabel(change)
      }
      Spacer(minLength: 0)
      if let trend = metric.trend {
        AdminStatsSpark(values: trend)
      }
    }
    .monospacedDigit()
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .padding(Spacing.sm)
    .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.md))
    .contentShape(.rect(cornerRadius: CornerRadius.md))
    .accessibilityElement(children: .combine)
  }

  private func changeLabel(_ change: AdminStats.Change) -> some View {
    HStack(spacing: Spacing.micro) {
      switch change.direction {
      case .up:
        Image(systemName: "arrow.up")
          .foregroundStyle(Color.tidexSuccess)
          .accessibilityLabel(Text(verbatim: "Up"))

      case .down:
        Image(systemName: "arrow.down")
          .foregroundStyle(Color.tidexWarning)
          .accessibilityLabel(Text(verbatim: "Down"))

      case .flat:
        EmptyView()
      }
      Text(verbatim: change.text)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .font(.tidexCaptionRegular)
  }
}

/// A tile's trend: bars with no axis, the latest one in full color. The stat it opens has the numbers.
private struct AdminStatsSpark: View {
  let values: [Int]

  var body: some View {
    let top = CGFloat(max(values.max() ?? 0, 1))
    HStack(alignment: .bottom, spacing: 1) {
      ForEach(Array(values.enumerated()), id: \.offset) { index, value in
        UnevenRoundedRectangle(topLeadingRadius: 1, topTrailingRadius: 1)
          .fill(Color.tidexBlue.opacity(index == values.count - 1 ? 1 : 0.4))
          .frame(height: 28 * CGFloat(value) / top)
      }
    }
    .frame(maxWidth: .infinity, minHeight: 28, alignment: .bottom)
    .padding(.top, Spacing.xxs)
    .accessibilityHidden(true)
  }
}

private struct AdminStatsItemTitle: View {
  let title: String
  let note: String?

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      Text(verbatim: title)
        .font(.tidexFootnoteStrong)
        .foregroundStyle(Color.tidexTextPrimary)
      if let note {
        Text(verbatim: note)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
  }
}

/// A list row per bar. A row with a key opens what it counts.
struct AdminStatsBars: View {
  let title: String?
  let note: String?
  let bars: [AdminStats.Bar]
  let period: AdminStats.Period

  var body: some View {
    if let title {
      AdminStatsItemTitle(title: title, note: note)
        .listRowSeparator(.hidden, edges: .bottom)
    }
    ForEach(bars) { bar in
      if let key = bar.key {
        NavigationLink {
          AdminStatDetailView(link: AdminStatLink(key: key, period: period))
        } label: {
          row(bar)
        }
      } else {
        row(bar)
      }
    }
    .listRowSeparator(.hidden)
  }

  private func row(_ bar: AdminStats.Bar) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xxxs) {
      TidexValueRow {
        Text(verbatim: bar.label)
          .foregroundStyle(Color.tidexTextPrimary)
      } value: {
        Text(verbatim: bar.text)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .font(.tidexSubheadline)
      ProgressView(value: min(max(bar.share, 0), 1))
        .tint(Color.tidexBlue)
        .accessibilityHidden(true)
    }
    .accessibilityElement(children: .combine)
  }
}

/// A few labeled columns, each one a button.
private struct AdminStatsColumns: View {
  private static let height: CGFloat = 96
  let title: String
  let note: String?
  let columns: [AdminStats.Column]
  let open: (String) -> Void

  var body: some View {
    let top = CGFloat(max(columns.map(\.value).max() ?? 0, 1))
    VStack(alignment: .leading, spacing: Spacing.sm) {
      AdminStatsItemTitle(title: title, note: note)
      HStack(alignment: .bottom, spacing: Spacing.xxs) {
        ForEach(columns) { column in
          Button {
            if let key = column.key { open(key) }
          } label: {
            columnView(column, top: top)
          }
          .buttonStyle(TidexPressStyle())
          .disabled(column.key == nil)
        }
      }
    }
    .padding(.vertical, Spacing.xxs)
  }

  private func columnView(_ column: AdminStats.Column, top: CGFloat) -> some View {
    VStack(spacing: Spacing.xxs) {
      Text(verbatim: column.text)
        .font(.tidexCaption)
        .foregroundStyle(Color.tidexTextPrimary)
      UnevenRoundedRectangle(
        topLeadingRadius: CornerRadius.xxs, topTrailingRadius: CornerRadius.xxs
      )
      .fill(Color.tidexBlue)
      .frame(maxWidth: 36)
      .frame(height: max(Self.height * CGFloat(column.value) / top, 1))
      Text(verbatim: column.label)
        .font(.tidexMicro)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .monospacedDigit()
    .lineLimit(1)
    .minimumScaleFactor(0.8)
    .frame(maxWidth: .infinity)
    .contentShape(Rectangle())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(verbatim: "\(column.label), \(column.text)"))
  }
}

#Preview {
  NavigationStack {
    AdminStatsView()
  }
}
