import SwiftUI

/// The Stats drawing for one month or one year. It holds no view model, so the design-review
/// screens render it from fixtures. A new page swaps values in place in one animation. The hero
/// stays the same view in both periods, so switching period rolls its numbers without moving it.
/// On a month page the month's standing in its year comes right under the hero, because every
/// month has one. A period with no shifts ends after the way to add one.
struct StatsContent: View {
  enum Page: Equatable {
    case month(StatsLattice)
    case year(StatsYearLattice)

    var hasShifts: Bool { metrics.shifts > 0 }

    fileprivate var metrics: StatsLattice.Metrics {
      switch self {
      case .month(let lattice): lattice.metrics
      case .year(let lattice): lattice.metrics
      }
    }
  }

  let page: Page
  let onSelectMonth: (FocusMonth) -> Void
  var isExporting: Bool = false
  /// Whether a period with no shifts keeps the space of the sections it hides. The screen asks
  /// for it when the page is scrolled down, so the scroll position holds.
  var keepsDetailSpace: Bool = false
  let onExport: () -> Void
  let onAddShift: () -> Void
  var onScrubbingChange: (Bool) -> Void = { _ in }

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      StatsHero(hero: hero, metrics: page.metrics)
      switch page {
      case .month(let lattice):
        yearSection(lattice.year)
        details {
          StatsPaceSection(pace: lattice.pace, onScrubbingChange: onScrubbingChange)
            .padding(.top, StatsRhythm.section)
          StatsWeeksSection(weeks: lattice.weeks)
            .padding(.top, StatsRhythm.section)
        }
      case .year(let lattice):
        details {
          StatsMonthsSection(months: lattice.months) { month in
            onSelectMonth(FocusMonth(year: lattice.year, month: month))
          }
          .padding(.top, StatsRhythm.section)
          StatsYearEmploymentSection(
            employment: lattice.employment, currentMonth: lattice.currentMonth
          )
          .padding(.top, StatsRhythm.section)
        }
      }
    }
    .animation(
      MotionTokens.optionalAnimation(.emphasis, reduceMotion: reduceMotion), value: page)
  }

  /// The sections that need shifts, and the export row. A period with no shifts shows the way
  /// to add a shift in their place, and ends there unless the screen asks it to keep the
  /// sections' space.
  @ViewBuilder
  private func details(@ViewBuilder _ sections: () -> some View) -> some View {
    if page.hasShifts || keepsDetailSpace {
      VStack(alignment: .leading, spacing: 0) {
        sections()
        StatsActionRow(
          title: .dataExportPdfButton, detail: exportPeriod, systemImage: "square.and.arrow.up",
          isBusy: isExporting, action: onExport
        )
        .accessibilityIdentifier("stats.export")
        .padding(.top, StatsRhythm.section)
      }
      .opacity(page.hasShifts ? 1 : 0)
      .allowsHitTesting(page.hasShifts)
      .accessibilityHidden(!page.hasShifts)
      .overlay(alignment: .top) {
        addShiftRow
          .opacity(page.hasShifts ? 0 : 1)
          .allowsHitTesting(!page.hasShifts)
          .accessibilityHidden(page.hasShifts)
      }
    } else {
      addShiftRow
    }
  }

  private var addShiftRow: some View {
    StatsActionRow(title: .shiftsEmptyAddShift, systemImage: "plus", action: onAddShift)
      .accessibilityIdentifier("stats.add-shift")
      .padding(.top, StatsRhythm.section)
  }

  private func yearSection(_ year: StatsLattice.Year) -> some View {
    StatsYearSection(year: year) { month in
      onSelectMonth(FocusMonth(year: year.year, month: month))
    }
    .padding(.top, StatsRhythm.section)
  }

  private var hero: StatsLattice.Hero {
    switch page {
    case .month(let lattice): lattice.hero
    case .year(let lattice): lattice.hero
    }
  }

  /// What the export row downloads: the month or the year on screen.
  private var exportPeriod: String {
    switch hero.period {
    case .month(let month, _): StatsFormat.monthName(month, withYear: true)
    case .year(let year): String(year)
    }
  }
}

extension View {
  /// The width cap and insets around the Stats content, shared by the screen and its
  /// design-review fixtures.
  func statsContentFrame() -> some View {
    frame(maxWidth: AdaptiveMaxWidth.tabContent)
      .contentMargins(for: .container, edges: .horizontal)
      // Clears the sync status pill that floats under the navigation bar.
      .padding(.top, Spacing.xxxl)
      // The screen keeps the floating month picker row clear below this with a content margin.
      .padding(.bottom, Spacing.xl)
      .frame(maxWidth: .infinity)
  }
}

/// A full-width text action under a hairline, with what it acts on at the trailing edge.
private struct StatsActionRow: View {
  let title: LocalizedStringResource
  var detail: String = ""
  let systemImage: String
  var isBusy: Bool = false
  let action: () -> Void

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  var body: some View {
    Button(action: action) {
      HStack(spacing: Spacing.sm) {
        labels
        ZStack {
          ProgressView()
            .opacity(isBusy ? 1 : 0)
          Image(systemName: systemImage)
            .font(.tidexBody)
            .opacity(isBusy ? 0 : 1)
        }
        .accessibilityHidden(true)
      }
      .foregroundStyle(Color.tidexBlueText)
      .padding(.vertical, Spacing.mlg)
      .overlay(alignment: .top) { StatsHairline() }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(isBusy)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(title))
    .accessibilityValue(Text(detail))
    .accessibilityAddTraits(.isButton)
  }

  /// Side by side, or stacked at accessibility sizes where both don't fit on a line.
  private var labels: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.micro))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    return layout {
      Text(title)
        .font(.tidexBodyMedium)
        .frame(maxWidth: .infinity, alignment: .leading)
      Text(detail)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
        .lineLimit(1)
    }
  }
}

/// The system share sheet for a file made on demand, which `ShareLink` can't present.
struct StatsShareSheet: UIViewControllerRepresentable {
  let url: URL

  func makeUIViewController(context: Context) -> UIActivityViewController {
    UIActivityViewController(activityItems: [url], applicationActivities: nil)
  }

  func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
