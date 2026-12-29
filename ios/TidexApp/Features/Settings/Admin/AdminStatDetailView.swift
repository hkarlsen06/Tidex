import Charts
import SwiftUI

/// One stat: what it counts, how it moved, and who is in it.
struct AdminStatDetailView: View {
  let link: AdminStatLink
  @State private var detail: AdminStatDetail?
  @State private var isSuperadmin = false
  @State private var loadFailed = false
  @State private var errorMessage: String?

  var body: some View {
    List {
      if let detail {
        AdminStatDetailSections(
          detail: detail, period: link.period, viewerIsSuperadmin: isSuperadmin
        ) {
          self.detail?.replace($0)
        }
      } else {
        AdminLoadPlaceholder(failed: loadFailed, retry: load)
          .listRowInsets(EdgeInsets())
          .listRowBackground(Color.clear)
      }
    }
    .tidexListBackground()
    .navigationTitle(detail?.title ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .task {
      isSuperadmin = await AdminAPI.currentUserIsSuperadmin()
      if detail == nil { await load() }
    }
    .adminErrorAlert($errorMessage)
  }

  private func load() async {
    do {
      detail = try await AdminAPI.statDetail(key: link.key, period: link.period)
      loadFailed = false
    } catch {
      guard !Task.isCancelled else { return }
      loadFailed = true
      errorMessage = error.localizedDescription
    }
  }
}

struct AdminStatDetailSections: View {
  let detail: AdminStatDetail
  let period: AdminStats.Period
  let viewerIsSuperadmin: Bool
  let onChange: (AdminUser) -> Void

  var body: some View {
    Section {
      header
        .listRowInsets(.vertical, 0)
        .listRowBackground(Color.clear)
    }
    Group {
      if let chart = detail.chart {
        Section {
          AdminStatChart(chart: chart)
        }
      }
      ForEach(detail.bars) { group in
        Section {
          AdminStatsBars(title: group.title, note: nil, bars: group.bars, period: period)
        }
      }
      ForEach(detail.people) { group in
        Section {
          ForEach(group.people) { person in
            NavigationLink {
              AdminUserDetailView(
                user: person.user, viewerIsSuperadmin: viewerIsSuperadmin, onChange: onChange)
            } label: {
              AdminStatPersonRow(person: person)
            }
          }
        } header: {
          peopleHeader(group)
        }
      }
    }
    .listRowBackground(Color.tidexSurfacePrimary)
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      Text(verbatim: detail.value)
        .font(.tidexAmountLarge)
        .monospacedDigit()
        .foregroundStyle(Color.tidexTextPrimary)
      Text(verbatim: detail.base)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextPrimary)
      if let explanation = detail.explanation {
        Text(verbatim: explanation)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .padding(.top, Spacing.xxs)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func peopleHeader(_ group: AdminStatDetail.PeopleGroup) -> some View {
    let shown = group.people.count
    let total = "\(group.total.formatted()) \(group.total == 1 ? "person" : "people")"
    return TidexValueRow {
      Text(verbatim: group.title)
        .font(.tidexTitle2)
        .foregroundStyle(Color.tidexTextPrimary)
    } value: {
      Text(verbatim: shown < group.total ? "First \(shown.formatted()) of \(total)" : total)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .textCase(nil)
  }
}

private struct AdminStatPersonRow: View {
  let person: AdminStatDetail.Person

  var body: some View {
    HStack(spacing: Spacing.sm) {
      AvatarView(
        url: person.user.avatarUrl,
        initials: FriendsAPIClient.initials(from: person.user.displayName),
        size: AvatarView.Size.medium)
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        AdminUserLabel(user: person.user)
        if let note = person.note {
          Text(verbatim: note)
            .font(.tidexCaptionRegular)
            .monospacedDigit()
            .foregroundStyle(Color.tidexTextSecondary)
        }
        AdminUserBadges(user: person.user)
      }
    }
    .accessibilityElement(children: .combine)
  }
}

/// The number over time, a bar per day or week.
private struct AdminStatChart: View {
  let chart: AdminStatDetail.Chart

  var body: some View {
    let points = chart.points
    // Whole-number ticks, so small counts don't get half-step gridlines.
    let top = max(points.map(\.value).max() ?? 0, 1)
    let step = max(Int((Double(points.count) / 4).rounded(.up)), 1)
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(verbatim: chart.title)
        .font(.tidexFootnoteStrong)
        .foregroundStyle(Color.tidexTextPrimary)
      Chart(points) { point in
        BarMark(x: .value("Date", point.label), y: .value("Count", point.value))
          .foregroundStyle(Color.tidexBlue)
      }
      .chartYScale(domain: 0...top)
      .chartYAxis {
        AxisMarks(position: .leading, values: Array(Set([0, top / 2, top])).sorted()) { _ in
          AxisGridLine().foregroundStyle(Color.tidexSeparator)
          AxisValueLabel().foregroundStyle(Color.tidexTextSecondary)
        }
      }
      .chartXAxis {
        AxisMarks { value in
          if value.index.isMultiple(of: step) {
            AxisValueLabel().foregroundStyle(Color.tidexTextSecondary)
          }
        }
      }
      .frame(height: 150)
    }
    .padding(.vertical, Spacing.xxs)
  }
}
