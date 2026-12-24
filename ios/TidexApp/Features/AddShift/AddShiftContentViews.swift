import SwiftUI
import UIKit

// MARK: - Single Shift Content

struct SingleShiftContent: View {
  @Bindable var viewModel: AddShiftViewModel
  var scrollProxy: ScrollViewProxy
  @Binding var focusedTimeField: TimeInputField?
  var usesColumns = false
  var calendarMaxWidth: CGFloat = .infinity

  var body: some View {
    let layout =
      usesColumns
      ? AnyLayout(HStackLayout(spacing: Spacing.xl))
      : AnyLayout(VStackLayout(spacing: Spacing.xs))
    layout {
      // No gap under the header row, as on Schedule.
      VStack(spacing: 0) {
        CalendarHeaderRow(
          totals: viewModel.toolbarTotals, secondaryStyle: .delta,
          secondaryCurrency: viewModel.toolbarTotals?.secondaryCurrency
        )
        .userCurrency(viewModel.toolbarTotals?.primaryCurrency ?? viewModel.currency)
        AddShiftCalendarView(viewModel: viewModel)
      }
      .frame(maxWidth: calendarMaxWidth)

      timeControls
        .frame(maxWidth: usesColumns ? 360 : .infinity)
    }
  }

  private var timeControls: some View {
    VStack(spacing: Spacing.xs) {
      if viewModel.shouldShowSingleTimeScopeHint {
        HStack(spacing: Spacing.xxxs) {
          Image(systemName: "info.circle")
            .font(.tidexMicro)
            .accessibilityHidden(true)
          Text(.addShiftSingleTimeScopeHint)
            .font(.tidexMicro)
            .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(Color.tidexTextMuted)
        .frame(maxWidth: .infinity, alignment: .leading)
      }

      if let reason = viewModel.paymentSuggestionReason {
        paymentSuggestion(reason: reason)
      }

      TimeRangePicker(
        startTime: $viewModel.startTime,
        endTime: $viewModel.endTime,
        scrollProxy: scrollProxy,
        scrollId: "singleTimePicker",
        focusedFieldBinding: $focusedTimeField,
        chipsAboveInputs: true
      )
    }
  }

  private func paymentSuggestion(reason: LocalizedStringResource) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      Text(.addShiftPaymentTitle)
        .font(.tidexLabelStrong)
        .foregroundStyle(Color.tidexTextPrimary)
        .accessibilityAddTraits(.isHeader)
      Text(reason)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
      Button {
        viewModel.proposePaymentAdjustment()
      } label: {
        Label(.addShiftPaymentAction, systemImage: "banknote")
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexBlueText)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
          .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .accessibilityIdentifier("add-shift.payment-adjustment")
    }
    .padding(.horizontal, Spacing.md)
    .padding(.top, Spacing.sm)
    .padding(.bottom, Spacing.xxs)
    .tidexRowSurface(cornerRadius: CornerRadius.lg)
  }
}

// MARK: - Recurring Shift Content

struct RecurringShiftContent: View {
  @Bindable var viewModel: AddShiftViewModel
  var scrollProxy: ScrollViewProxy
  @Binding var focusedTimeField: TimeInputField?

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.mlg) {
      titleSection

      CalendarHeaderRow(
        totals: viewModel.toolbarTotals, secondaryStyle: .delta,
        secondaryCurrency: viewModel.toolbarTotals?.secondaryCurrency
      )
      .userCurrency(viewModel.toolbarTotals?.primaryCurrency ?? viewModel.currency)

      RecurringCalendarView(viewModel: viewModel)
        .monthSwipeGesture(
          onSwipeLeft: { viewModel.goToNextMonth() },
          onSwipeRight: { viewModel.goToPreviousMonth() },
          isEnabled: true
        )

      // Chip bar showing selected anchor days
      WeekdayChipBar(
        selectedDays: viewModel.selectedDays,
        onRemove: { weekday in
          viewModel.removeAnchor(weekday: weekday)
        }
      )

      Divider()
        .background(Color.tidexBorder)

      TimeRangePicker(
        startTime: $viewModel.startTime,
        endTime: $viewModel.endTime,
        scrollProxy: scrollProxy,
        scrollId: "recurringTimePicker",
        focusedFieldBinding: $focusedTimeField,
        chipsAboveInputs: true
      )

      RepeatIntervalPicker(interval: $viewModel.repeatInterval)

      Divider()
        .background(Color.tidexBorder)

      DurationPicker(endCondition: $viewModel.endCondition)
    }
  }

  private var titleSection: some View {
    Text(.addShiftRecurringHeader)
      .font(.tidexScreenTitle)
      .foregroundStyle(Color.tidexTextPrimary)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

// MARK: - Back Swipe

/// Turns off the full-width back swipe while the screen is in the window, so a right swipe
/// on the calendar or month picker changes month instead of popping the screen.
/// The edge swipe and back button still go back.
struct FullWidthBackSwipeBlocker: UIViewRepresentable {
  func makeUIView(context _: Context) -> BlockerView {
    BlockerView()
  }

  func updateUIView(_: BlockerView, context _: Context) {}

  final class BlockerView: UIView {
    private weak var blockedRecognizer: UIGestureRecognizer?

    override func didMoveToWindow() {
      super.didMoveToWindow()
      blockedRecognizer?.isEnabled = true
      blockedRecognizer = nil
      guard window != nil else { return }

      let navigationController =
        sequence(first: self as UIResponder, next: \.next)
        .first { $0 is UINavigationController } as? UINavigationController
      blockedRecognizer = navigationController?.interactiveContentPopGestureRecognizer
      blockedRecognizer?.isEnabled = false
    }
  }
}

/// Content of the add screen: mode body, submit error and the bottom controls.
struct AddShiftScreenContent: View {
  let viewModel: AddShiftViewModel
  let showsWorkSetupPlaceholder: Bool
  let isKeyboardVisible: Bool
  @Binding var focusedTimeField: TimeInputField?
  let onBackgroundTap: () -> Void
  let onStartFresh: () -> Void
  let onSave: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ZStack(alignment: .bottom) {
      // Background that fills entire screen including safe areas
      TidexAppBackground()

      if showsWorkSetupPlaceholder {
        WorkSetupRequiredPlaceholder()
      } else {
        VStack(spacing: 0) {
          modeContent
            .clipped()

          if !isKeyboardVisible {
            AddShiftBottomControls(
              viewModel: viewModel,
              onStartFresh: onStartFresh,
              onSave: onSave
            )
            .fixedSize(horizontal: false, vertical: true)
            .transition(.opacity)
          }
        }
      }
    }
  }

  private var modeContent: some View {
    GeometryReader { geometry in
      ScrollViewReader { scrollProxy in
        AddShiftModeContent(
          viewModel: viewModel,
          focusedTimeField: $focusedTimeField,
          scrollProxy: scrollProxy,
          availableWidth: geometry.size.width.layoutLength(),
          // The reader's size already excludes the safe areas, though it still reports them.
          availableHeight: geometry.size.height.layoutLength()
        )
        .onTapGesture(perform: onBackgroundTap)
        .safeAreaInset(edge: .bottom, spacing: 0) {
          if !isKeyboardVisible { submitErrorBanner }
        }
        .motionAnimation(.feedback, value: viewModel.error, reduceMotion: reduceMotion)
      }
    }
  }

  @ViewBuilder
  private var submitErrorBanner: some View {
    if let error = viewModel.error {
      ErrorBanner(
        message: error,
        onRetry: {
          Task {
            switch viewModel.mode {
            case .single:
              await viewModel.submitSingleShifts()

            case .recurring:
              // The preview checks the form as it is now against the saved shifts.
              viewModel.error = nil
              viewModel.showPreview()

            case .events:
              await viewModel.submitEvent()
            }
          }
        },
        onDismiss: { viewModel.error = nil }
      )
      .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.md))
      .frame(maxWidth: AdaptiveMaxWidth.tabContent)
      .tidexContainerMargins()
      .padding(.bottom, Spacing.xs)
      .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
    }
  }
}

/// Scrollable body of the add screen for the current mode.
struct AddShiftModeContent: View {
  @Bindable var viewModel: AddShiftViewModel
  @Binding var focusedTimeField: TimeInputField?
  let scrollProxy: ScrollViewProxy
  let availableWidth: CGFloat
  let availableHeight: CGFloat
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  private var usesColumns: Bool {
    availableWidth >= 700 && !dynamicTypeSize.isAccessibilitySize
  }

  /// Full width, like the Schedule calendar, unless a full-width month would push the time
  /// fields off a short screen such as a folded iPhone Duo.
  private var singleCalendarMaxWidth: CGFloat {
    if usesColumns {
      return 400
    }
    // A six-week month, plus the header and time fields at the default text size.
    let gridHeightPerWidth = 6 / (7 * CalendarGridHelper.cellAspectRatio)
    let heightAroundGrid: CGFloat = 210
    return max(336, (availableHeight - heightAroundGrid) / gridHeightPerWidth)
  }

  @Environment(\.horizontalSizeClass) private var horizontalSizeClass

  var body: some View {
    switch viewModel.mode {
    case .single:
      singleContent

    case .recurring:
      recurringContent

    case .events:
      eventContent
    }
  }

  /// Single mode: the month sits where Schedule's does on a phone and is centered in columns.
  /// It only scrolls when it doesn't fit.
  /// No pull-to-refresh, so dragging down never fights the back gesture.
  private var singleContent: some View {
    ScrollView {
      VStack(spacing: 0) {
        if usesColumns {
          Spacer()
        }

        SingleShiftContent(
          viewModel: viewModel, scrollProxy: scrollProxy,
          focusedTimeField: $focusedTimeField,
          usesColumns: usesColumns,
          calendarMaxWidth: singleCalendarMaxWidth
        )
        .frame(maxWidth: usesColumns ? 820 : AdaptiveMaxWidth.tabContent)
        .padding(.horizontal, horizontalSizeClass == .regular ? Spacing.md : Spacing.xs)
        .padding(.top, usesColumns ? 0 : CalendarGridHelper.phoneMonthTopPadding)
        .onGeometryChange(for: CGSize.self) {
          $0.size
        } action: { _ in
          revealFocusedTimeFields()
        }

        Spacer()
      }
      // Fill exactly the space above the controls, so it only scrolls on screens
      // too small for the calendar.
      .frame(maxWidth: .infinity, minHeight: availableHeight)
      .contentShape(Rectangle())
      .monthSwipeGesture(
        onSwipeLeft: { viewModel.goToNextMonth() },
        onSwipeRight: { viewModel.goToPreviousMonth() },
        isEnabled: true
      )
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrollIndicators(.hidden)
    .onChange(of: focusedTimeField) { _, _ in
      revealFocusedTimeFields()
    }
    .onChange(of: CGSize(width: availableWidth, height: availableHeight)) { _, _ in
      revealFocusedTimeFields()
    }
  }

  private func revealFocusedTimeFields() {
    DispatchQueue.main.async {
      guard let focusedTimeField else { return }
      MotionTokens.animate(.subtle, reduceMotion: reduceMotion) {
        scrollProxy.scrollTo(
          TimeRangePicker.FieldScrollID(pickerID: "singleTimePicker", field: focusedTimeField),
          anchor: focusedTimeField == .start ? .top : .bottom
        )
      }
    }
  }

  /// Recurring mode: scrollable content (more elements)
  private var recurringContent: some View {
    ScrollView {
      VStack(spacing: Spacing.lg) {
        RecurringShiftContent(
          viewModel: viewModel, scrollProxy: scrollProxy,
          focusedTimeField: $focusedTimeField)
      }
      .frame(maxWidth: AdaptiveMaxWidth.tabContent)
      .padding(.horizontal, horizontalSizeClass == .regular ? Spacing.md : Spacing.xs)
      .padding(.top, Spacing.md)
      .frame(maxWidth: .infinity)
      .frame(minHeight: availableHeight, alignment: .center)
    }
    .scrollDismissesKeyboard(.interactively)
    .contentMargins(
      .bottom, Spacing.md, for: .scrollContent
    )
  }

  private var eventContent: some View {
    ScrollView {
      VStack(spacing: Spacing.lg) {
        EventContent(viewModel: viewModel, focusedTimeField: $focusedTimeField)
      }
      .frame(maxWidth: AdaptiveMaxWidth.tabContent)
      .padding(.horizontal, horizontalSizeClass == .regular ? Spacing.md : Spacing.xs)
      .padding(.top, Spacing.md)
      .frame(maxWidth: .infinity)
      .frame(minHeight: availableHeight, alignment: .top)
    }
    .scrollDismissesKeyboard(.interactively)
    .contentMargins(
      .bottom, Spacing.md, for: .scrollContent
    )
  }
}
