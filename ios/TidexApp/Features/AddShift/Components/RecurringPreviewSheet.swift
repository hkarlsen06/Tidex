import SwiftUI

/// Sheet showing preview of all projected recurring shifts before confirmation
struct RecurringPreviewSheet: View {
  var viewModel: AddShiftViewModel
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private static let errorAnchor = "recurring-preview.error"

  /// Whether the pattern is indefinite (endless)
  private var isIndefinite: Bool {
    viewModel.endCondition == nil
  }

  var body: some View {
    NavigationStack {
      VStack(spacing: 0) {
        preview
        actions
      }
      .background(TidexAppBackground())
      .navigationTitle(String(localized: .previewTitle))
      .navigationBarTitleDisplayMode(.inline)
      .toolbarBackground(Color.tidexBackground, for: .navigationBar)
    }
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
  }

  private var preview: some View {
    ScrollViewReader { proxy in
      ScrollView {
        SummaryHeader(
          totalCount: viewModel.cachedProjectedDates.count,
          conflictCount: viewModel.cachedConflictDates.count,
          startTime: viewModel.startTimeString,
          endTime: viewModel.endTimeString,
          isIndefinite: isIndefinite
        )

        projectedDates

        if let error = viewModel.error {
          ErrorBanner(message: error)
            .tidexContainerMargins()
            .padding(.bottom, Spacing.md)
            .id(Self.errorAnchor)
        }
      }
      .scrollBounceBehavior(.basedOnSize)
      .onChange(of: viewModel.error, initial: true) { _, error in
        guard error != nil else { return }
        MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
          proxy.scrollTo(Self.errorAnchor, anchor: .bottom)
        }
      }
    }
  }

  private var projectedDates: some View {
    LazyVStack(spacing: Spacing.xs) {
      ForEach(Array(viewModel.cachedProjectedDates.prefix(50).enumerated()), id: \.offset) {
        _, dateISO in
        ProjectedShiftRow(
          dateISO: dateISO,
          startTime: viewModel.startTimeString,
          endTime: viewModel.endTimeString,
          hasConflict: viewModel.cachedConflictDates.contains(dateISO)
        )
      }

      if viewModel.cachedProjectedDates.count > 50 {
        MoreShiftsIndicator(
          remainingCount: viewModel.cachedProjectedDates.count - 50,
          isIndefinite: isIndefinite
        )
      }
    }
    .tidexContainerMargins()
    .padding(.vertical, Spacing.md)
    .monospacedDigit()
  }

  private var actions: some View {
    ActionButtons(
      isLoading: viewModel.isLoading,
      onCancel: { dismiss() },
      onConfirm: { Task { await viewModel.submitRecurringShift() } }
    )
  }
}

// MARK: - Summary Header

private struct SummaryHeader: View {
  let totalCount: Int
  let conflictCount: Int
  let startTime: String
  let endTime: String
  let isIndefinite: Bool

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  /// Title text - shows "Recurring Shifts" for indefinite, count for limited
  private var titleText: String {
    if isIndefinite {
      return String(localized: .previewOngoingShifts)
    }
    return String(localized: .previewShiftsCount(totalCount))
  }

  /// Subtitle text - shows "Repeats indefinitely" for indefinite, time for limited
  private var subtitleText: String {
    let timeRange = ShiftCardFormatter.localizedTimeRange(
      start: startTime,
      end: endTime,
      locale: Locale.appLocale,
      separator: " - "
    )
    if isIndefinite {
      return "\(timeRange) · " + String(localized: .previewOngoingHint)
    }
    return timeRange
  }

  var body: some View {
    let summaryLayout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    VStack(spacing: Spacing.sm) {
      summaryLayout {
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          HStack(spacing: Spacing.xs) {
            Text(titleText)
              .font(.tidexLargeTitle)
              .foregroundStyle(Color.tidexTextPrimary)

            if isIndefinite {
              Image(systemName: "infinity")
                .font(.tidexHeadline)
                .foregroundStyle(Color.tidexBlueText)
                .accessibilityHidden(true)
            }
          }

          Text(subtitleText)
            .font(.tidexBody)
            .foregroundStyle(Color.tidexTextSecondary)
            .environment(\.layoutDirection, .leftToRight)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)

        if conflictCount > 0 {
          ConflictBadge(count: conflictCount)
        }
      }

      if conflictCount > 0 {
        ConflictWarning(count: conflictCount)
      }
    }
    .monospacedDigit()
    .tidexContainerMargins()
    .padding(.vertical, Spacing.md)
    .background(Color.tidexSurfacePrimary, ignoresSafeAreaEdges: [])
  }
}

// MARK: - Conflict Badge

private struct ConflictBadge: View {
  let count: Int

  var body: some View {
    HStack(spacing: Spacing.xxs) {
      Image(systemName: "exclamationmark.triangle.fill")
        .font(.tidexCaptionRegular)
        .accessibilityHidden(true)

      Text(String(localized: .previewConflictBadge(count)))
        .font(.tidexLabelStrong)
    }
    .foregroundStyle(Color.tidexTextOnWarning)
    .padding(.horizontal, Spacing.sm)
    .padding(.vertical, Spacing.xxxs)
    .background(Color.tidexWarning)
    .clipShape(Capsule())
  }
}

// MARK: - Conflict Warning

private struct ConflictWarning: View {
  let count: Int

  private var warningText: String {
    String(localized: .previewConflictWarningPlural(count))
  }

  var body: some View {
    HStack(spacing: Spacing.xs) {
      Image(systemName: "exclamationmark.triangle")
        .foregroundStyle(Color.tidexWarning)
        .accessibilityHidden(true)

      Text(warningText)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .padding(Spacing.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Color.tidexWarning.opacity(0.1))
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
  }
}

// MARK: - Projected Shift Row

private struct ProjectedShiftRow: View {
  let dateISO: String
  let startTime: String
  let endTime: String
  let hasConflict: Bool

  @Environment(\.layoutDirection) private var layoutDirection

  private var formattedDate: String {
    guard let date = Date.fromISODateString(dateISO) else { return dateISO }
    return date.formatted(
      .dateTime.weekday(.wide).day().month(.wide).year().locale(.appLocale)
    ).sentenceCased()
  }

  private var timeRangeText: String {
    ShiftCardFormatter.localizedTimeRange(
      start: startTime,
      end: endTime,
      locale: Locale.appLocale,
      separator: " - "
    )
  }

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        Text(formattedDate)
          .font(.tidexBodyMedium)
          .foregroundStyle(hasConflict ? Color.tidexTextMuted : Color.tidexTextPrimary)
          .strikethrough(hasConflict)

        Text(timeRangeText)
          .font(.tidexSubheadline)
          .foregroundStyle(hasConflict ? Color.tidexTextMuted : Color.tidexTextSecondary)
          .strikethrough(hasConflict)
          .environment(\.layoutDirection, .leftToRight)
      }

      Spacer()

      if hasConflict {
        Image(systemName: "xmark.circle.fill")
          .foregroundStyle(Color.tidexWarning)
      } else {
        Image(systemName: "checkmark.circle.fill")
          .foregroundStyle(Color.tidexSuccess)
      }
    }
    .padding(Spacing.md)
    .background(hasConflict ? Color.tidexWarning.opacity(0.08) : Color.tidexSurfacePrimary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      Text(
        verbatim: hasConflict
          ? "\(formattedDate), \(timeRangeText), \(String(localized: .shiftsAccessibilityPreviewSkipped))"
          : "\(formattedDate), \(timeRangeText)")
    )
  }
}

// MARK: - More Shifts Indicator

private struct MoreShiftsIndicator: View {
  let remainingCount: Int
  let isIndefinite: Bool

  private var displayText: String {
    if isIndefinite {
      return String(localized: .previewContinuesIndefinitely)
    }
    return String(localized: .previewMoreShifts(remainingCount))
  }

  var body: some View {
    HStack(spacing: Spacing.xs) {
      if isIndefinite {
        Image(systemName: "infinity")
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexBlueText)
      }

      Text(displayText)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextMuted)
    }
    .padding()
    .frame(maxWidth: .infinity)
    .background(Color.tidexSurfaceSecondary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
  }
}

// MARK: - Action Buttons

private struct ActionButtons: View {
  let isLoading: Bool
  let onCancel: () -> Void
  let onConfirm: () -> Void

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.xs))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    layout {
      Button(action: onCancel) {
        Text(.previewCancel)
          .font(.tidexButton)
          .foregroundStyle(isLoading ? Color.tidexTextMuted : Color.tidexBlueText)
          .tidexActionLabel()
      }

      Button(action: onConfirm) {
        Text(.previewConfirm)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexTextOnBrand)
          .tidexActionLabel()
          .tidexBusyLabel(isLoading)
          .background(Color.tidexBrandPrimary, in: Capsule())
      }
      .accessibilityLabel(Text(.previewConfirm))
      .accessibilityValue(isLoading ? Text(.commonLoading) : Text(verbatim: ""))
    }
    .buttonStyle(TidexPressStyle())
    .disabled(isLoading)
    .motionAnimation(.affordance, value: isLoading, reduceMotion: reduceMotion)
    .tidexContainerMargins()
    .padding(.vertical, Spacing.sm)
    .background(Color.tidexSurfacePrimary, ignoresSafeAreaEdges: .bottom)
    .overlay(alignment: .top) { Divider() }
  }
}

// MARK: - Preview

#Preview {
  RecurringPreviewSheet(viewModel: AddShiftViewModel())
}
