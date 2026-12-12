// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable closure_body_length conditional_returns_on_newline
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface file_length
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_name file_types_order no_magic_numbers prefer_self_in_static_references
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable type_body_length type_contents_order
import SwiftUI

// MonthNavigationDirection is defined in MonthSwipeGesture.swift
// This file provides animation utilities for month transitions

// MARK: - Animation State Environment

extension EnvironmentValues {
  /// Whether a month transition animation is currently in progress
  /// Use this to defer data updates until animation completes
  @Entry var isMonthAnimating: Bool = false
}

// MARK: - Layout Constants

/// Layout constants for the floating MonthPicker above the tab bar
enum MonthPickerLayout {
  private static let cornerRadiusDivisor: CGFloat = 2

  internal static let enabledOpacity: Double = 1
  internal static let disabledOpacity: Double = 0.6

  /// Horizontal padding for the MonthPicker pill
  /// This value is calculated so the edges of the MonthPicker align with
  /// where a 30pt corner radius "flattens out" on a full-width element
  internal static let horizontalPadding: CGFloat = 40

  /// Aligns the floating month controls with the native iPhone tab bar capsule.
  internal static let tabBarAlignedHorizontalPadding: CGFloat = 24

  /// Bottom padding between MonthPicker and tab bar
  internal static let bottomPadding: CGFloat = 8

  /// Height of the MonthPicker pill
  internal static let height: CGFloat = 50

  /// Corner radius for the glass effect
  internal static let cornerRadius: CGFloat = height / cornerRadiusDivisor

  /// Total inset needed to keep content above the floating month picker
  internal static let totalBottomInset: CGFloat = height + bottomPadding

  /// Room for both chevrons and a short month, so a control beside the pill gives way before
  /// the pill clips.
  internal static let minimumWidth: CGFloat = 140
}

// MARK: - Month Transition Configuration

/// Configuration for month transition animations
struct MonthTransitionConfig {
  /// Duration of the transition (in seconds)
  let duration: Double
  /// Spring response for the animation
  let springResponse: Double
  /// Spring damping fraction
  let dampingFraction: Double
  /// Horizontal offset for slide transitions
  let slideOffset: CGFloat
  /// Vertical offset for text transitions
  let textOffset: CGFloat
  /// Stagger delay between cards
  let staggerDelay: Double
  /// Whether to use compact vertical layout for month/year
  let isCompact: Bool

  static let `default` = Self(
    duration: 0.35,
    springResponse: 0.35,
    dampingFraction: 0.85,
    slideOffset: 60,
    textOffset: 20,
    staggerDelay: 0.05,
    isCompact: false
  )

  static let fast = Self(
    duration: 0.25,
    springResponse: 0.25,
    dampingFraction: 0.9,
    slideOffset: 40,
    textOffset: 15,
    staggerDelay: 0.03,
    isCompact: false
  )

  static let compact = Self(
    duration: 0.3,
    springResponse: 0.3,
    dampingFraction: 0.85,
    slideOffset: 40,
    textOffset: 15,
    staggerDelay: 0.03,
    isCompact: true
  )
}

// MARK: - Month Transition Effect

/// Represents the animation state for month transitions
struct MonthTransitionPhase: Equatable {
  let year: Int
  let month: Int
  let direction: MonthNavigationDirection?

  var id: String { "\(year)-\(month)" }
}

// MARK: - Card Transition Modifier

/// A view modifier that applies slide transition to cards
/// Similar to the Next.js calendar grid animation
/// Uses horizontal left/right animation.
struct CardTransitionModifier: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.layoutDirection) private var layoutDirection
  let phase: MonthTransitionPhase
  let index: Int
  let config: MonthTransitionConfig

  @State private var isAppearing = false
  @State private var isSliding = false

  func body(content: Content) -> some View {
    // Each month has a new grid identity. Keep the moving layer alive across those replacements.
    VStack(spacing: 0) { content }
      .offset(x: visibleOffsetX)
      .opacity(isAppearing || reduceMotion || slideOffset == 0 ? 1 : 0)
      .motionProbe("month-card", visibleOffsetX)
      .onChange(of: phase.id, initial: true) { _, _ in
        guard !reduceMotion, slideOffset != 0 else {
          isAppearing = true
          return
        }
        // A second tap changes the displayed days immediately. Let the grid finish its
        // current slide instead of moving it back to the starting edge.
        guard !isSliding else { return }
        isSliding = true
        isAppearing = false
        let delay = Double(index) * config.staggerDelay
        withAnimation(
          .spring(response: config.springResponse, dampingFraction: config.dampingFraction)
            .delay(delay)
        ) {
          isAppearing = true
        } completion: {
          isSliding = false
        }
      }
  }

  private var slideOffset: CGFloat {
    guard let direction = phase.direction else { return 0 }
    let base = direction == .next ? config.slideOffset : -config.slideOffset
    if layoutDirection == .rightToLeft {
      return -base
    }
    return base
  }

  private var visibleOffsetX: CGFloat {
    guard !reduceMotion else { return 0 }
    return isAppearing ? 0 : slideOffset
  }
}

// MARK: - Month Year Picker Sheet

/// A sheet with a year stepper and a month grid. Tapping a month selects it and closes the sheet.
struct MonthYearPickerSheet: View {
  @Binding var isPresented: Bool
  let currentYear: Int
  let currentMonth: Int
  let onSelect: (Int, Int) -> Void

  @State private var selectedYear: Int
  @State private var contentHeight: CGFloat = 400
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.layoutDirection) private var layoutDirection
  @ScaledMetric(relativeTo: .body) private var monthCellHeight: CGFloat = 48

  /// Five years back to five years forward, widened to include the displayed year.
  private var yearBounds: ClosedRange<Int> {
    let currentCalendarYear = realMonth.year
    return min(currentYear, currentCalendarYear - 5)...max(currentYear, currentCalendarYear + 5)
  }

  private var shortMonthNames: [String] {
    FormatterCache.monthNameFormatter(locale: .appLocale)
      .shortStandaloneMonthSymbols
      .map { $0.sentenceCased() }
  }

  /// Current real month/year for the "This month" button
  private var realMonth: (year: Int, month: Int) {
    Date.currentYearMonth()
  }

  private var isShowingCurrentMonth: Bool {
    currentYear == realMonth.year && currentMonth == realMonth.month
  }

  private var columns: [GridItem] {
    Array(
      repeating: GridItem(.flexible(), spacing: Spacing.xs),
      count: dynamicTypeSize.isAccessibilitySize ? 2 : 3
    )
  }

  init(
    isPresented: Binding<Bool>, currentYear: Int, currentMonth: Int,
    onSelect: @escaping (Int, Int) -> Void
  ) {
    self._isPresented = isPresented
    self.currentYear = currentYear
    self.currentMonth = currentMonth
    self.onSelect = onSelect
    self._selectedYear = State(initialValue: currentYear)
  }

  var body: some View {
    // Sized to its content at default text sizes. At accessibility sizes it opens full height
    // and scrolls.
    ScrollView {
      VStack(spacing: Spacing.lg) {
        yearStepper
        monthGrid
        thisMonthButton
      }
      .tidexContainerMargins()
      .padding(.top, Spacing.xl)
      .padding(.bottom, Spacing.md)
      .frame(maxWidth: .infinity, alignment: .top)
      .measureSheetContentHeight { contentHeight = $0 }
    }
    .scrollBounceBehavior(.basedOnSize)
    .background(Color.tidexBackground)
    .presentationBackground(Color.tidexBackground)
    .presentationDetents(
      dynamicTypeSize.isAccessibilitySize ? [.large] : [.height(contentHeight)]
    )
    .presentationDragIndicator(.visible)
  }

  private var yearStepper: some View {
    HStack(spacing: Spacing.xs) {
      yearButton(
        icon: layoutDirection == .rightToLeft ? "chevron.right" : "chevron.left",
        label: .commonPreviousYear,
        identifier: "month-picker.year.previous",
        isEnabled: selectedYear > yearBounds.lowerBound
      ) { selectedYear -= 1 }

      Text(String(selectedYear))
        .font(.title2.weight(.semibold).monospacedDigit())
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(1)
        .minimumScaleFactor(0.65)
        .contentTransition(reduceMotion ? .identity : .numericText(value: Double(selectedYear)))
        .frame(maxWidth: .infinity)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("month-picker.year")

      yearButton(
        icon: layoutDirection == .rightToLeft ? "chevron.left" : "chevron.right",
        label: .commonNextYear,
        identifier: "month-picker.year.next",
        isEnabled: selectedYear < yearBounds.upperBound
      ) { selectedYear += 1 }
    }
    .sensoryFeedback(.selection, trigger: selectedYear)
  }

  private func yearButton(
    icon: String, label: LocalizedStringResource, identifier: String, isEnabled: Bool,
    action: @escaping () -> Void
  ) -> some View {
    Button {
      MotionTokens.animate(.feedback, reduceMotion: reduceMotion, action)
    } label: {
      Image(systemName: icon)
        .font(.body.weight(.semibold))
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .accessibilityHidden(true)
        .foregroundStyle(Color.tidexBlueText)
        .frame(
          width: min(Spacing.buttonHeight, monthCellHeight - Spacing.xs),
          height: min(Spacing.buttonHeight, monthCellHeight - Spacing.xs)
        )
        .background(Color.tidexBlue.opacity(0.1), in: Circle())
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .buttonRepeatBehavior(.enabled)
    .disabled(!isEnabled)
    .opacity(isEnabled ? 1 : 0.5)
    .accessibilityLabel(Text(label))
    .accessibilityIdentifier(identifier)
  }

  private var monthGrid: some View {
    LazyVGrid(columns: columns, spacing: Spacing.xs) {
      ForEach(1...12, id: \.self) { month in
        let isSelected = selectedYear == currentYear && month == currentMonth
        let isToday = selectedYear == realMonth.year && month == realMonth.month
        Button {
          onSelect(selectedYear, month)
          isPresented = false
        } label: {
          Text(shortMonthNames[month - 1])
        }
        .accessibilityLabel(monthAccessibilityLabel(month))
        .buttonStyle(
          MonthCellButtonStyle(isSelected: isSelected, isToday: isToday, minHeight: monthCellHeight)
        )
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityIdentifier("month-picker.month.\(month)")
      }
    }
  }

  private func monthAccessibilityLabel(_ month: Int) -> Text {
    let date = Calendar.gregorianCurrent.date(
      from: DateComponents(year: selectedYear, month: month))
    let style = Date.FormatStyle(locale: .appLocale, calendar: .gregorianCurrent).month(.wide)
      .year()
    return Text(date ?? Date(), format: style)
  }

  private var thisMonthButton: some View {
    Button {
      onSelect(realMonth.year, realMonth.month)
      isPresented = false
    } label: {
      Text(.commonThisMonth)
    }
    .buttonStyle(MonthPickerCurrentButtonStyle(isSelected: isShowingCurrentMonth))
    .disabled(isShowingCurrentMonth)
  }
}

private struct MonthCellButtonStyle: ButtonStyle {
  let isSelected: Bool
  let isToday: Bool
  let minHeight: CGFloat

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.body.weight(isSelected || isToday ? .semibold : .regular))
      .foregroundStyle(foreground)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity, minHeight: max(44, minHeight))
      .background(
        isSelected ? Color.tidexBlue : Color.tidexSurfacePrimary,
        in: RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
      )
      .overlay(
        RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
          .strokeBorder(border, lineWidth: isToday && !isSelected ? 1.5 : 1)
      )
      .contentShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
      .tidexPressFeedback(isPressed: configuration.isPressed)
  }

  private var foreground: Color {
    if isSelected { return .tidexTextOnBrand }
    return isToday ? .tidexBlueText : .tidexTextPrimary
  }

  private var border: Color {
    if isSelected { return .clear }
    return isToday ? .tidexBlueText : .tidexBorderSubtle.opacity(0.4)
  }
}

private struct MonthPickerCurrentButtonStyle: ButtonStyle {
  let isSelected: Bool

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.body.weight(.semibold))
      .foregroundStyle(isSelected ? Color.tidexTextSecondary : Color.tidexBlueText)
      .tidexActionLabel()
      .background(
        isSelected ? Color.tidexSurfaceSecondary : Color.tidexBlue.opacity(0.1),
        in: Capsule()
      )
      .tidexPressFeedback(isPressed: configuration.isPressed)
  }
}

// MARK: - Animated Month Header

/// An animated header showing month and year with horizontal text transitions
/// Supports swipe gestures for month navigation and tap to open month/year picker
/// "Return to current month" functionality is in the MonthYearPickerSheet
struct AnimatedMonthHeader: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.layoutDirection) private var layoutDirection
  let monthName: String
  let year: Int
  let phase: MonthTransitionPhase
  let config: MonthTransitionConfig
  let onPrevious: () -> Void
  let onNext: () -> Void
  let onNavigateToMonth: ((Int, Int) -> Void)?
  let isLoading: Bool

  @State private var monthScale: CGFloat = 1.0
  @State private var showingMonthPicker = false
  @ScaledMetric(relativeTo: .body) private var navPillVisualSize: CGFloat = 36
  private let navTapTargetSize: CGFloat = 44
  private let navTextSafeInset: CGFloat = Spacing.xl
  @ScaledMetric(relativeTo: .body) private var navIconSize: CGFloat = 16

  /// Current real month/year for long press "jump to current month"
  private var currentMonth: (year: Int, month: Int) {
    Date.currentYearMonth()
  }

  /// Whether we're already on the current month
  private var isOnCurrentMonth: Bool {
    phase.year == currentMonth.year && phase.month == currentMonth.month
  }

  /// Short year format (2 digits) - e.g., "26" for 2026
  private var shortYear: String {
    String(format: "%02d", year % 100)
  }

  /// "Sep" for September, in the locale `SharedMonthContext` names the month in.
  private var shortMonthName: String {
    let symbols =
      FormatterCache.monthNameFormatter(locale: .current).shortStandaloneMonthSymbols ?? []
    return symbols.indices.contains(phase.month - 1) ? symbols[phase.month - 1] : monthName
  }

  private var previousIcon: String {
    layoutDirection == .rightToLeft ? "chevron.right" : "chevron.left"
  }

  private var nextIcon: String {
    layoutDirection == .rightToLeft ? "chevron.left" : "chevron.right"
  }

  var body: some View {
    Group {
      if config.isCompact {
        compactLayout
      } else {
        defaultLayout
      }
    }
    .sheet(isPresented: $showingMonthPicker) {
      MonthYearPickerSheet(
        isPresented: $showingMonthPicker,
        currentYear: phase.year,
        currentMonth: phase.month
      ) { selectedYear, selectedMonth in
        onNavigateToMonth?(selectedYear, selectedMonth)
      }
    }
    .sensoryFeedback(.impact(weight: .medium), trigger: phase.id)
  }

  // MARK: - Compact Layout (for Add tab)

  private var compactLayout: some View {
    HStack(spacing: Spacing.xs) {
      // Previous button
      pillNavigationButton(icon: previousIcon, label: .commonPreviousMonth, action: onPrevious)

      // Month and Year - vertically stacked, centered, takes available space
      // Shows full year when space allows, truncates to 2 digits if needed
      ViewThatFits(in: .horizontal) {
        // Try full year first
        compactMonthYearLabel(yearText: String(year))
        // Fall back to short year if needed
        compactMonthYearLabel(yearText: shortYear)
      }
      .frame(maxWidth: .infinity, minHeight: navTapTargetSize)
      .contentShape(Rectangle())
      .id("month-\(phase.id)")
      .transition(textTransition)
      .scaleEffect(monthScale)
      .animation(
        reduceMotion
          ? nil : .spring(response: config.springResponse, dampingFraction: config.dampingFraction),
        value: phase.id
      )
      .highPriorityGesture(
        LongPressGesture(minimumDuration: 0.35)
          .onEnded { _ in
            Haptics.play(.heavy)
            jumpToCurrentMonth()
          }
      )
      .onTapGesture {
        Haptics.play(.light)
        showMonthPicker()
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits([.isButton, .isHeader])
      .accessibilityHint(Text(.commonAccessibilityMonthPickerHint))
      .accessibilityAction(named: Text(.commonThisMonth)) { jumpToCurrentMonth() }
      .accessibilityIdentifier("month-header.title")

      // Next button
      pillNavigationButton(icon: nextIcon, label: .commonNextMonth, action: onNext)
    }
    .contentShape(Rectangle())
    .gesture(swipeGesture)
  }

  // MARK: - Default Layout (for Dashboard/Shifts)

  private var defaultLayout: some View {
    ZStack {
      // Center section: Month and Year (fills available space, text centered)
      // A narrow pill shortens the month before the year.
      ViewThatFits(in: .horizontal) {
        monthYearLabel(month: monthName, yearText: String(year))
        monthYearLabel(month: shortMonthName, yearText: String(year))
        monthYearLabel(month: shortMonthName, yearText: shortYear)
      }
      .frame(maxWidth: .infinity, minHeight: navTapTargetSize)
      .padding(.horizontal, navTextSafeInset)
      .contentShape(Rectangle())
      .id("month-\(phase.id)")
      .transition(textTransition)
      .scaleEffect(monthScale)
      .animation(
        reduceMotion
          ? nil : .spring(response: config.springResponse, dampingFraction: config.dampingFraction),
        value: phase.id
      )
      .highPriorityGesture(
        LongPressGesture(minimumDuration: 0.35)
          .onEnded { _ in
            Haptics.play(.heavy)
            jumpToCurrentMonth()
          }
      )
      .onTapGesture {
        Haptics.play(.light)
        showMonthPicker()
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits([.isButton, .isHeader])
      .accessibilityHint(Text(.commonAccessibilityMonthPickerHint))
      .accessibilityAction(named: Text(.commonThisMonth)) { jumpToCurrentMonth() }
      .accessibilityIdentifier("month-header.title")
    }
    .frame(maxWidth: .infinity)
    .overlay(alignment: .leading) {
      edgeNavigationButton(icon: previousIcon, label: .commonPreviousMonth, action: onPrevious)
    }
    .overlay(alignment: .trailing) {
      edgeNavigationButton(icon: nextIcon, label: .commonNextMonth, action: onNext)
    }
    .padding(.horizontal, Spacing.xsm)
    .frame(minHeight: MonthPickerLayout.height)
    .contentShape(Rectangle())
    .gesture(swipeGesture)
  }

  // MARK: - Shared Helpers

  /// Reusable month/year label for ViewThatFits (default layout - horizontal)
  @ViewBuilder
  private func monthYearLabel(month: String, yearText: String) -> some View {
    HStack(spacing: Spacing.xxxs) {
      Text(month.sentenceCased())
        .accessibilityLabel(Text(verbatim: monthName.sentenceCased()))
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(1)
        .minimumScaleFactor(0.4)

      Text(yearText)
        .accessibilityLabel(Text(verbatim: String(year)))
        .font(.tidexSubheadline)
        .monospacedDigit()
        .foregroundStyle(Color.tidexTextSecondary)
        .lineLimit(1)
        .minimumScaleFactor(0.4)
    }
  }

  /// Reusable month/year label for ViewThatFits (compact layout - vertical)
  @ViewBuilder
  private func compactMonthYearLabel(yearText: String) -> some View {
    VStack(spacing: 0) {
      Text(monthName.sentenceCased())
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(1)

      Text(yearText)
        .accessibilityLabel(Text(verbatim: String(year)))
        .font(.tidexSubheadline)
        .monospacedDigit()
        .foregroundStyle(Color.tidexTextSecondary)
    }
  }

  private func showMonthPicker() {
    guard !reduceMotion else {
      monthScale = 1.0
      showingMonthPicker = true
      return
    }
    // Bounce animation on tap
    withAnimation(
      .spring(response: 0.15, dampingFraction: 0.5), completionCriteria: .logicallyComplete
    ) {
      monthScale = 0.95
    } completion: {
      withAnimation(.spring(response: 0.2, dampingFraction: 0.6)) {
        monthScale = 1.0
      }
      // Show picker after bounce completes
      showingMonthPicker = true
    }
  }

  /// Jump to the current month on long press
  private func jumpToCurrentMonth() {
    // Only navigate if not already on current month
    guard !isOnCurrentMonth else { return }

    guard !reduceMotion else {
      monthScale = 1.0
      onNavigateToMonth?(currentMonth.year, currentMonth.month)
      return
    }

    // Bounce animation
    withAnimation(
      .spring(response: 0.15, dampingFraction: 0.5), completionCriteria: .logicallyComplete
    ) {
      monthScale = 0.95
    } completion: {
      withAnimation(.spring(response: 0.2, dampingFraction: 0.6)) {
        monthScale = 1.0
      }
      onNavigateToMonth?(currentMonth.year, currentMonth.month)
    }
  }

  private var swipeGesture: some Gesture {
    DragGesture(minimumDistance: 30)
      .onEnded { value in
        let horizontal = value.translation.width
        let vertical = abs(value.translation.height)

        guard abs(horizontal) > vertical else { return }

        if horizontal > 0 {
          onPrevious()
        } else {
          onNext()
        }
      }
  }

  // MARK: - Subviews

  @ViewBuilder
  private func pillNavigationButton(
    icon: String, label: LocalizedStringResource, action: @escaping () -> Void
  ) -> some View {
    Button {
      action()
    } label: {
      Image(systemName: icon)
        .font(.system(size: min(navIconSize, Spacing.iconSize), weight: .semibold))
        .foregroundStyle(Color.tidexBlueText)
        .accessibilityLabel(Text(label))
        .frame(
          width: min(navPillVisualSize, navTapTargetSize),
          height: min(navPillVisualSize, navTapTargetSize)
        )
        .background(Color.tidexBlue.opacity(0.1))
        .clipShape(Circle())
        .frame(width: navTapTargetSize, height: navTapTargetSize)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    // Navigation is always enabled - data loading happens in background
    // Visual feedback via subtle opacity when loading
    .opacity(isLoading ? 0.7 : 1.0)
    .buttonRepeatBehavior(.enabled)
  }

  @ViewBuilder
  private func edgeNavigationButton(
    icon: String, label: LocalizedStringResource, action: @escaping () -> Void
  ) -> some View {
    Button {
      action()
    } label: {
      Image(systemName: icon)
        .font(.system(size: min(navIconSize, Spacing.iconSize), weight: .semibold))
        .foregroundStyle(Color.tidexBlueText)
        .accessibilityLabel(Text(label))
        .frame(width: navTapTargetSize, height: navTapTargetSize)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .opacity(isLoading ? 0.7 : 1.0)
    .buttonRepeatBehavior(.enabled)
  }

  // MARK: - Transitions

  private var textTransition: AnyTransition {
    if reduceMotion {
      return .opacity
    }
    let direction = phase.direction
    let base: CGFloat = direction == .next ? config.textOffset : -config.textOffset
    let offset: CGFloat = layoutDirection == .rightToLeft ? -base : base

    // SwiftUI removes the old label with the transition it had when it was inserted, so a
    // directional removal would slide the wrong way right after a change of direction.
    return .asymmetric(
      insertion: .offset(x: offset).combined(with: .opacity),
      removal: .opacity
    )
  }
}

// MARK: - View Extensions

extension View {
  /// Applies a card transition animation for month changes
  /// - Parameters:
  ///   - phase: The current month transition phase
  ///   - index: The card index (for staggered animation)
  ///   - config: Animation configuration
  func cardTransition(
    phase: MonthTransitionPhase,
    index: Int = 0,
    config: MonthTransitionConfig = .default
  ) -> some View {
    modifier(CardTransitionModifier(phase: phase, index: index, config: config))
  }
}

// Preview disabled - requires full app context with MonthNavigationDirection
// See MainTabView.swift for usage examples
