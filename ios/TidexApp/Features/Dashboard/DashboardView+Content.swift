import SwiftUI

extension DashboardView {

  // MARK: - Card Content

  /// Card content with pull-to-refresh and swipe gestures
  /// Month picker is handled separately in the main body so it's always visible
  @ViewBuilder
  func cardContent(data: DashboardData) -> some View {  // swiftlint:disable:this type_contents_order
    centeredDashboardCards {
      animatedCardContent(data: data)
    }
    .userCurrency(data.currency)
  }

  /// Keep short months centered and let longer content scroll clear of the floating controls.
  private func centeredDashboardCards<Content: View>(
    @ViewBuilder content: @escaping () -> Content
  ) -> some View {
    PullToRefreshContainer(
      alignment: dynamicTypeSize.isAccessibilitySize ? .top : .center,
      onRefresh: { await viewModel.refresh() }
    ) {
      content()
        .frame(maxWidth: AdaptiveMaxWidth.tabContent)
        .padding(.horizontal, dynamicTypeSize.isAccessibilitySize ? 0 : Spacing.lg)
        .tidexContainerMargins()
        .padding(.top, Spacing.lg)
        .padding(.bottom, MonthPickerLayout.totalBottomInset + Spacing.lg)
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  // MARK: - Animated Card Content

  @ViewBuilder
  private func animatedCardContent(data: DashboardData) -> some View {  // swiftlint:disable:this cyclomatic_complexity function_body_length line_length type_contents_order
    let now = Date()  // swiftlint:disable:this explicit_type_interface
    let calendar = Calendar.gregorianCurrent  // swiftlint:disable:this explicit_type_interface
    let isViewingCurrentMonth = data.isViewingCurrentMonth  // swiftlint:disable:this explicit_type_interface
    let preliminaryPayrollVariants = viewModel.payrollCardVariants(  // swiftlint:disable:this explicit_type_interface
      fallback: data,
      defaultTitle: String(localized: .dashboardPayroll)
    )
    let nextPayoutLabel = String(localized: .dashboardNextPayout)  // swiftlint:disable:this explicit_type_interface
    let selectedPayoutDate: Date = preliminaryPayrollVariants.first?.payoutDate ?? data.payrollDate
    let payrollDayStart: Date = calendar.startOfDay(for: selectedPayoutDate)
    let payrollDayEnd =  // swiftlint:disable:this explicit_type_interface
      calendar.date(byAdding: .day, value: 1, to: payrollDayStart) ?? payrollDayStart
    let isOnOrBeforePayrollDay = now < payrollDayEnd  // swiftlint:disable:this explicit_type_interface
    let selectedPayoutYM = selectedPayoutDate.yearMonth()  // swiftlint:disable:this explicit_type_interface
    let current = Date.currentYearMonth()  // swiftlint:disable:this explicit_type_interface
    let selectedPayoutIsInCurrentMonth =  // swiftlint:disable:this explicit_type_interface
      selectedPayoutYM.year == current.year && selectedPayoutYM.month == current.month
    let currentMonthStart = calendar.date(  // swiftlint:disable:this explicit_type_interface
      from: calendar.dateComponents([.year, .month], from: now))  // swiftlint:disable:this multiline_arguments_brackets
    let payrollProgressStartDate: (Date) -> Date? = { payoutDate in
      return viewModel.currentPayrollProgressStartDate(for: payoutDate, now: now)
        ?? currentMonthStart
    }
    let canManuallySetPayrollStatus =  // swiftlint:disable:this explicit_type_interface
      isViewingCurrentMonth && selectedPayoutIsInCurrentMonth && isOnOrBeforePayrollDay
    let isCurrentAdvancedNextPayout =  // swiftlint:disable:this explicit_type_interface
      !isViewingCurrentMonth
      && viewModel.isCurrentMonthAdvancedNextPayoutDate(selectedPayoutDate, now: now)
    let shouldShowLivePayrollProgress = isViewingCurrentMonth || isCurrentAdvancedNextPayout  // swiftlint:disable:this explicit_type_interface line_length

    let payrollOverrideUserId = coordinator.getCurrentUserId()  // swiftlint:disable:this explicit_type_interface
    let payrollMarkedReceived = viewModel.isPayrollReceivedOverrideForDisplayedMonth(  // swiftlint:disable:this explicit_type_interface line_length
      userId: payrollOverrideUserId
    )
    let effectivePayrollHasPassed: Bool = {
      guard isViewingCurrentMonth else { return data.payrollHasPassed }  // swiftlint:disable:this conditional_returns_on_newline line_length
      if calendar.isDate(selectedPayoutDate, inSameDayAs: now) {
        return payrollMarkedReceived
      }
      return !isOnOrBeforePayrollDay
    }()

    // Determine payroll label based on whether viewing current month
    let payrollLabel: String = {
      if isViewingCurrentMonth {
        return effectivePayrollHasPassed
          ? String(localized: .dashboardPreviousPayout)
          : nextPayoutLabel
      }

      if selectedPayoutYM.year < current.year
        || (selectedPayoutYM.year == current.year && selectedPayoutYM.month < current.month)
      {
        return String(localized: .dashboardEarlierPayout)
      }

      if isCurrentAdvancedNextPayout {
        return nextPayoutLabel
      }

      if selectedPayoutYM.year > current.year
        || (selectedPayoutYM.year == current.year && selectedPayoutYM.month > current.month)
      {
        return String(localized: .dashboardFuturePayout)
      }

      if effectivePayrollHasPassed {
        return String(localized: .dashboardPreviousPayout)
      }

      // Fallback for non-current month views that resolve to the real current payout month.
      // This should be uncommon, but keeps the label neutral instead of implying today-relative
      // "next payout" semantics while browsing months.
      return String(localized: .dashboardPayroll)
    }()

    // Calculate progress from the previous payroll date to the selected payout.
    let defaultPayrollProgress: Double? = {
      guard shouldShowLivePayrollProgress, !effectivePayrollHasPassed else { return nil }  // swiftlint:disable:this conditional_returns_on_newline line_length

      guard let progressStartDate = payrollProgressStartDate(payrollDayStart) else {
        return nil
      }

      let totalDuration = payrollDayStart.timeIntervalSince(progressStartDate)  // swiftlint:disable:this explicit_type_interface line_length
      let elapsed = now.timeIntervalSince(progressStartDate)  // swiftlint:disable:this explicit_type_interface

      guard totalDuration > 0 else {
        // Edge case: payroll is on the 1st
        return 100
      }

      let progress = (elapsed / totalDuration) * 100  // swiftlint:disable:this explicit_type_interface
      // Clamp to 1-100 (minimum 1% so users recognize it's a progress bar)
      return max(1, min(100, progress))
    }()

    let payrollVariants = viewModel.payrollCardVariants(fallback: data, defaultTitle: payrollLabel)  // swiftlint:disable:this explicit_type_interface line_length
    let isPayrollCardLoading = viewModel.payrollCardSnapshot == nil  // swiftlint:disable:this explicit_type_interface
    if let selectedPayrollVariant = payrollVariants.first {
      let showsMultiWorkplacePayroll = !selectedPayrollVariant.badges.isEmpty  // swiftlint:disable:this explicit_type_interface line_length
      let selectedPayrollProgress: Double? = {
        if !showsMultiWorkplacePayroll {
          return defaultPayrollProgress
        }

        guard shouldShowLivePayrollProgress else {
          return nil
        }

        let selectedPayrollDayStart: Date =
          calendar.startOfDay(for: selectedPayrollVariant.payoutDate)
        let selectedPayrollDayEnd =  // swiftlint:disable:this explicit_type_interface
          calendar.date(byAdding: .day, value: 1, to: selectedPayrollDayStart)
          ?? selectedPayrollDayStart
        guard now < selectedPayrollDayEnd else { return nil }  // swiftlint:disable:this conditional_returns_on_newline

        guard let progressStartDate = payrollProgressStartDate(selectedPayrollDayStart) else {
          return nil
        }

        let totalDuration = selectedPayrollDayStart.timeIntervalSince(progressStartDate)  // swiftlint:disable:this explicit_type_interface line_length
        let elapsed = now.timeIntervalSince(progressStartDate)  // swiftlint:disable:this explicit_type_interface
        guard totalDuration > 0 else { return 100 }  // swiftlint:disable:this conditional_returns_on_newline

        let progress = (elapsed / totalDuration) * 100  // swiftlint:disable:this explicit_type_interface
        return max(1, min(100, progress))
      }()

      // Cards stay in place - only numbers animate on month change (like Next.js)
      VStack(spacing: Spacing.lg) {  // swiftlint:disable:this closure_body_length
        // Total Card (Displayed Month) - THE ANCHOR
        // Numbers animate smoothly when values change
        let toggleMixedCurrencyBreakdown = {  // swiftlint:disable:this explicit_type_interface
          if data.currentMonthCurrencyAggregate.hasMixedCurrency {
            Haptics.play(.medium)
            showMixedCurrencyBreakdownPopover.toggle()
          }
        }
        TotalCard(
          gross: data.currentMonthGross,
          net: data.currentMonthNet,
          completedGross: data.currentMonthCompletedGross,
          completedNet: data.currentMonthCompletedNet,
          shiftCount: data.currentMonthShiftCount,
          plannedCount: data.currentMonthPlannedCount,
          percentageChange: data.percentageChangeVsPrevious,
          taxEnabled: data.currentMonthTaxEnabled,
          monthName: data.currentMonthName,
          showsCurrencyBreakdownCue: data.currentMonthCurrencyAggregate.hasMixedCurrency,
          isElevated: false
        )
        .contentShape(Rectangle())
        .onTapGesture(perform: toggleMixedCurrencyBreakdown)
        .accessibilityElement(children: .combine)
        .accessibilityAction(.default, toggleMixedCurrencyBreakdown)
        .accessibilityAddTraits(
          data.currentMonthCurrencyAggregate.hasMixedCurrency ? .isButton : []
        )
        .accessibilityHint(
          data.currentMonthCurrencyAggregate.hasMixedCurrency
            ? Text(.dashboardTotalMixedCurrencyHint) : Text(verbatim: "")
        )
        .popover(isPresented: $showMixedCurrencyBreakdownPopover) {
          MixedCurrencyBreakdownPopover(entries: data.currentMonthCurrencyAggregate.secondary)
            .presentationCompactAdaptation(.popover)
        }

        if viewModel.shouldShowDashboardClockButtons {
          clockButtonsSection()
        }

        // The previous payout is reached from the payout details sheet, so the payout
        // and the featured shift are the only rows here.
        VStack(spacing: Spacing.sm) {
          payrollCardSection(
            selectedVariant: selectedPayrollVariant,
            variantCount: payrollVariants.count,
            canManuallySetPayrollStatus: canManuallySetPayrollStatus,
            payrollMarkedReceived: payrollMarkedReceived,
            payrollOverrideUserId: payrollOverrideUserId,
            payrollProgress: isPayrollCardLoading ? nil : selectedPayrollProgress,
            isLoading: isPayrollCardLoading,
            showsLoadingShimmer: false
          )
          .frame(
            minHeight: usesFixedCardHeights ? payrollSectionMinHeight : nil,
            alignment: .top
          )

          featuredShiftSection(data: data)
            .frame(
              minHeight: usesFixedCardHeights ? featuredSectionMinHeight : nil, alignment: .top)
        }
      }
      .contentShape(Rectangle())
      // Simultaneous, so a vertical drag on the cards still scrolls them at large sizes.
      .simultaneousGesture(monthSwipeGesture())
    } else {
      EmptyView()
    }
  }

  private func monthSwipeGesture() -> some Gesture {  // swiftlint:disable:this type_contents_order
    DragGesture(minimumDistance: 30)  // swiftlint:disable:this no_magic_numbers
      .onEnded { value in
        let horizontal = value.translation.width  // swiftlint:disable:this explicit_type_interface
        let vertical = abs(value.translation.height)  // swiftlint:disable:this explicit_type_interface

        guard abs(horizontal) > vertical else { return }  // swiftlint:disable:this conditional_returns_on_newline

        Haptics.play(.medium)

        let isRTL = layoutDirection == .rightToLeft  // swiftlint:disable:this explicit_type_interface
        if horizontal < 0 {
          if isRTL {
            viewModel.goToPreviousMonth()
          } else {
            viewModel.goToNextMonth()
          }
        } else {
          if isRTL {
            viewModel.goToNextMonth()
          } else {
            viewModel.goToPreviousMonth()
          }
        }
      }
  }

  private func clockButtonsLayout<Buttons: View>(
    @ViewBuilder _ buttons: () -> Buttons
  ) -> some View {
    let controls: Buttons = buttons()
    return ViewThatFits(in: .horizontal) {
      if !dynamicTypeSize.isAccessibilitySize {
        HStack(spacing: Spacing.sm) { controls }
      }
      VStack(spacing: Spacing.sm) { controls }
    }
  }

  private func clockButtonsSection() -> some View {
    clockButtonsLayout {  // swiftlint:disable:this closure_body_length
      clockButton(
        title: .dashboardClockIn,
        systemImage: "play.fill",
        isEnabled: viewModel.isClockInEnabled
      ) {
        guard viewModel.isClockInEnabled else { return }  // swiftlint:disable:this conditional_returns_on_newline
        Haptics.play(.medium)
        Task {
          let cachedJobs = viewModel.clockSelectableJobsSnapshot()  // swiftlint:disable:this explicit_type_interface
          if cachedJobs.count > 1 {
            clockInJobOptions = cachedJobs
            showClockInJobChooser = true
            return
          }
          if cachedJobs.count == 1 {
            await handleClockIn(jobId: cachedJobs.first?.id)
            return
          }
          clockInJobOptions = []
          showClockInJobChooser = true
        }
      }

      clockButton(
        title: .dashboardClockOut,
        systemImage: "stop.fill",
        isEnabled: viewModel.isClockOutEnabled
      ) {
        guard viewModel.isClockOutEnabled else { return }  // swiftlint:disable:this conditional_returns_on_newline
        Haptics.play(.medium)
        Task {
          await clockOut()
        }
      }
    }
  }

  private func clockButton(  // swiftlint:disable:this type_contents_order
    title: LocalizedStringResource,
    systemImage: String,
    isEnabled: Bool,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      Label {
        Text(title)
          .font(.tidexLabel)
      } icon: {
        Image(systemName: systemImage)
          .font(.tidexCaption)
      }
      .tidexActionLabel()
      .foregroundStyle(isEnabled ? Color.tidexBlueText : Color.tidexTextSecondary)
      .background(
        isEnabled ? Color.tidexBlue.opacity(0.08) : Color.tidexSurfacePrimary,
        in: Capsule()
      )
      .overlay {
        if isEnabled {
          Capsule().strokeBorder(Color.tidexBlueText.opacity(0.24), lineWidth: 1)
        }
      }
    }
    .buttonStyle(TidexPressStyle())
    .disabled(!isEnabled)
  }

  @ViewBuilder
  private func clockButtonsSkeletonSection() -> some View {  // swiftlint:disable:this type_contents_order
    clockButtonsLayout {
      clockButton(
        title: .dashboardClockIn,
        systemImage: "play.fill",
        isEnabled: false,
        action: {}
      )

      clockButton(
        title: .dashboardClockOut,
        systemImage: "stop.fill",
        isEnabled: false,
        action: {}
      )
    }
    .redacted(reason: .placeholder)
    .shimmer(isActive: true)
    .accessibilityHidden(true)
  }

  @ViewBuilder
  private func payrollCardSection(  // swiftlint:disable:this function_body_length function_parameter_count line_length type_contents_order
    selectedVariant: PayrollCardVariant,
    variantCount: Int,
    canManuallySetPayrollStatus: Bool,
    payrollMarkedReceived: Bool,
    payrollOverrideUserId: String?,
    payrollProgress: Double?,
    isLoading: Bool = false,
    showsLoadingShimmer: Bool = true
  ) -> some View {
    let showsWorkplaceVariants = variantCount > 1  // swiftlint:disable:this explicit_type_interface
    let showsGroupedWorkplaces = !selectedVariant.badges.isEmpty  // swiftlint:disable:this explicit_type_interface
    // The received override only changes anything on payday, so the visible toggle is payday-only.
    let showsReceivedToggle =  // swiftlint:disable:this explicit_type_interface
      canManuallySetPayrollStatus && !isLoading
      && Calendar.gregorianCurrent.isDateInToday(selectedVariant.payoutDate)
    let toggleReceived = {  // swiftlint:disable:this explicit_type_interface
      Haptics.play(payrollMarkedReceived ? .medium : .success)
      if payrollMarkedReceived {
        viewModel.clearPayrollReceivedOverrideForDisplayedMonth(userId: payrollOverrideUserId)
      } else {
        viewModel.markPayrollReceivedForDisplayedMonth(userId: payrollOverrideUserId)
      }
    }

    let card = PayrollCard(  // swiftlint:disable:this explicit_type_interface
      payrollDate: selectedVariant.payoutDate,
      label: selectedVariant.title,
      labelColorHex: selectedVariant.colorHex,
      labelIsWorkplace: showsWorkplaceVariants || showsGroupedWorkplaces,
      workplaceBadges: selectedVariant.badges,
      gross: selectedVariant.gross,
      net: selectedVariant.net,
      tax: selectedVariant.tax,
      taxEnabled: selectedVariant.taxEnabled,
      hasPayrollAdjustments: selectedVariant.hasPayrollAdjustments,
      otherCurrencies: selectedVariant.otherCurrenciesText,
      otherCurrenciesHavePay: selectedVariant.otherCurrencyTotals.contains { $0.gross > 0 },
      progress: payrollProgress,
      isLoading: isLoading,
      showsLoadingShimmer: showsLoadingShimmer,
      isElevated: false,
      isMarkedReceived: payrollMarkedReceived,
      onToggleReceived: showsReceivedToggle ? toggleReceived : nil
    )

    let openPayrollDetails = {  // swiftlint:disable:this explicit_type_interface
      guard !isLoading else { return }  // swiftlint:disable:this conditional_returns_on_newline
      Haptics.play(.medium)
      selectedPayrollDetailsVariant = selectedVariant
    }

    // Re-runs when another celebration closes or the payout turns positive, so payday waits
    // its turn instead of being skipped.
    let celebrationManager = ShiftCompletionCelebrationManager.shared  // swiftlint:disable:this explicit_type_interface
    let paydayAmount: Double =
      selectedVariant.taxEnabled
      ? (selectedVariant.net ?? selectedVariant.gross) : selectedVariant.gross
    let paydayCelebrationID: String? =
      showsReceivedToggle && paydayAmount > 0 && celebrationManager.celebrationData == nil
      ? selectedVariant.payoutDate.toISODateString()
      : nil

    card
      .task(id: paydayCelebrationID) {
        guard paydayCelebrationID != nil, let payrollOverrideUserId else { return }  // swiftlint:disable:this conditional_returns_on_newline line_length
        celebrationManager.celebratePaydayIfNeeded(
          userId: payrollOverrideUserId,
          payoutDate: selectedVariant.payoutDate,
          amount: paydayAmount,
          currency: selectedVariant.currency
        )
      }
      .userCurrency(selectedVariant.currency)
      .accessibilityIdentifier("home.payroll-card")
      .contentShape(Rectangle())
      .onTapGesture(perform: openPayrollDetails)
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, openPayrollDetails)
      .accessibilityHint(Text(.dashboardPayrollDetailsTitle))
      // The skeleton has no text, so an empty button would be announced.
      .accessibilityHidden(isLoading)
      .accessibilityActions {
        if showsReceivedToggle {
          Button(
            payrollMarkedReceived
              ? String(localized: .dashboardPayrollStatusNotReceived)
              : String(localized: .dashboardPayrollMarkReceived),
            action: toggleReceived
          )
        }
      }
      .contextMenu {
        if canManuallySetPayrollStatus, !isLoading {
          Button {
            Haptics.play(.medium)
            viewModel.markPayrollReceivedForDisplayedMonth(userId: payrollOverrideUserId)
          } label: {
            Label(
              String(localized: .dashboardPayrollStatusReceived),
              systemImage: payrollMarkedReceived ? "checkmark.circle.fill" : "circle"
            )
          }

          Button {
            Haptics.play(.medium)
            viewModel.clearPayrollReceivedOverrideForDisplayedMonth(
              userId: payrollOverrideUserId)  // swiftlint:disable:this multiline_arguments_brackets
          } label: {
            Label(
              String(localized: .dashboardPayrollStatusNotReceived),
              systemImage: payrollMarkedReceived ? "circle" : "checkmark.circle.fill"
            )
          }
        }
      }
  }

  // MARK: - Featured Shift Section

  /// Featured shift card with fixed height to prevent layout jumps
  @ViewBuilder
  private func featuredShiftSection(data: DashboardData) -> some View {  // swiftlint:disable:this type_contents_order
    let isPaused = scenePhase != .active || selectedTab != .home
    let schedule: AdaptiveTimelineSchedule = {
      if case .temporary = viewModel.activeClockState {
        return .periodic(by: 1, paused: isPaused)
      }
      if let target = countdownTarget(for: data) {
        return .shift(
          shiftDate: target.shiftDate,
          startTime: target.startTime,
          endTime: target.endTime,
          activeInterval: 1,
          paused: isPaused
        )
      }
      return .periodic(by: 60, paused: true)
    }()
    TimelineView(schedule) { context in
      featuredShiftContent(data: data, now: context.date)
    }
  }

  @ViewBuilder
  private func featuredShiftContent(data: DashboardData, now: Date) -> some View {  // swiftlint:disable:this function_body_length line_length type_contents_order
    Group {  // swiftlint:disable:this closure_body_length
      if case .temporary(let session) = viewModel.activeClockState {
        let temporaryShift = viewModel.temporaryFeaturedShift(  // swiftlint:disable:this explicit_type_interface
          from: session,
          at: now
        )
        let shiftJob = viewModel.jobForTemporarySession(session)  // swiftlint:disable:this explicit_type_interface
        let openTemporaryReview = {  // swiftlint:disable:this explicit_type_interface
          Haptics.play(.medium)
          Task {
            await presentTemporaryClockReview(session)
          }
        }
        FeaturedShiftCard(
          shift: temporaryShift,
          isToday: true,
          isBestShift: false,
          countdownText: String(localized: .commonInProgress),
          progress: 0,
          finalCountdownSeconds: nil,
          showTimeRangeEndSkeleton: false,
          surfaceStyle: .flat
        )
        .userCurrency(shiftJob?.currency ?? data.currency)
        .contentShape(Rectangle())
        .onTapGesture(perform: openTemporaryReview)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits([.isButton, .updatesFrequently])
        .accessibilityAction(.default, openTemporaryReview)
      } else if let featuredItem = data.featuredItem {
        switch featuredItem {
        case .shift(let featuredShift):
          // Only show progress bar for active shifts (matching Next.js behavior)
          let state = countdownState(for: data, now: now)  // swiftlint:disable:this explicit_type_interface
          let isActive = state?.isActive ?? false
          let shiftProgress: Double? = isActive ? state?.progress : nil
          let displayedFeaturedShift: ShiftWithComputations =
            isActive
            ? viewModel.liveFeaturedShiftWhileOngoing(from: featuredShift, at: now)
            : featuredShift
          let shiftJob = viewModel.jobForShift(featuredShift)  // swiftlint:disable:this explicit_type_interface
          let openFeaturedShift = {  // swiftlint:disable:this explicit_type_interface
            Haptics.play(.medium)
            if isActive {
              if viewModel.shouldShowDashboardClockButtons {
                selectedShift = featuredShift
              } else {
                featuredShiftActionTarget = featuredShift
                showFeaturedShiftActions = true
              }
            } else {
              selectedShift = featuredShift
            }
          }
          FeaturedShiftCard(
            shift: displayedFeaturedShift,
            isToday: data.isFeaturedItemToday,
            isBestShift: data.featuredShiftIsBestShift,
            countdownText: state?.text,
            progress: shiftProgress,
            finalCountdownSeconds: state?.finalSeconds,
            surfaceStyle: .flat
          )
          .userCurrency(shiftJob?.currency ?? data.currency)
          .contentShape(Rectangle())
          .onTapGesture(perform: openFeaturedShift)
          .accessibilityElement(children: .combine)
          .accessibilityAddTraits([.isButton, .updatesFrequently])
          .accessibilityAction(.default, openFeaturedShift)

        case .event(let event, let coveredDateISO):  // swiftlint:disable:this pattern_matching_keywords
          VStack(spacing: Spacing.sm) {
            EventRowCard(
              event: event,
              coveredDateISO: coveredDateISO,
              onTap: {
                Haptics.play(.medium)
                selectedEvent = EventSheetSelection(event: event, startInEditMode: false)
              },
              showTodayHighlight: false,
              isElevated: false
            )

            featuredEventFooter(event, now: now, state: countdownState(for: data, now: now))
          }
        }
      } else if !hasAnyShifts {
        FirstShiftPrompt(carriedShift: carriedDemoShift) {
          if carriedDemoShift != nil, OnboardingFirstShiftCarryoverStore.moveToAddShiftDraft() {
            OnboardingFunnelRecorder.shared.record("demo_shift_prefilled")
          }
          coordinator.pendingDeepLink = .addShift(mode: nil, date: nil)
        }
      } else {
        EmptyShiftCard(
          onAddShift: {
            coordinator.pendingDeepLink = .addShift(mode: nil, date: nil)
          },
          isElevated: false
        )
      }
    }
  }

  private func clockOut() async {  // swiftlint:disable:this type_contents_order
    do {
      let route = try await viewModel.routeClockOut()  // swiftlint:disable:this explicit_type_interface
      if case .temporaryReview(let session) = route {
        await presentTemporaryClockReview(session)
      } else if case .persistedEnded = route {
        AccessibilityNotification.Announcement(String(localized: .dashboardAccessibilityClockedOut))
          .post()
      }
    } catch {
      showEndShiftError(error)
    }
  }

  // swiftlint:disable:next type_contents_order
  /// A shift that could not be ended stays as it was, and Home says why.
  func showEndShiftError(_ error: Error) {
    operationErrorMessage =
      (error as? DashboardViewModel.ClockError)?.errorDescription
      ?? ErrorTranslations.translate(error)
  }

  // swiftlint:disable:next type_contents_order
  /// Siri's Clock Out action opens Home with this link.
  func handleClockOutDeepLink(_ deepLink: AppCoordinator.DeepLink?) {
    guard deepLink == .clockOut else { return }  // swiftlint:disable:this conditional_returns_on_newline
    coordinator.clearPendingDeepLink()
    Task {
      await clockOut()
    }
  }

  private func presentTemporaryClockReview(_ session: TemporaryClockSession) async {  // swiftlint:disable:this line_length type_contents_order
    if viewModel.clockSelectableJobsSnapshot().isEmpty {
      _ = await viewModel.clockSelectableJobs()
    }
    temporaryClockReviewSession = session
  }

  func handleClockIn(jobId: String?) async {  // swiftlint:disable:this type_contents_order
    if let job = await viewModel.clockJobRequiringPaySetup(jobId: jobId) {
      pendingClockAction = .clockIn(jobId: job.id)
      clockPaySetupJob = job
      return
    }

    await viewModel.clockIn(jobId: jobId)
    if case .temporary = viewModel.activeClockState {
      AccessibilityNotification.Announcement(String(localized: .dashboardAccessibilityClockedIn))
        .post()
    }
  }

  func completeClockPaySetup(for job: Job, input: JobPaySetupInput) async -> Bool {  // swiftlint:disable:this line_length type_contents_order
    let didSave = await viewModel.completeClockPaySetup(for: job, input: input)  // swiftlint:disable:this explicit_type_interface line_length
    guard didSave else { return false }  // swiftlint:disable:this conditional_returns_on_newline

    let pendingAction = pendingClockAction  // swiftlint:disable:this explicit_type_interface
    pendingClockAction = nil

    switch pendingAction {
    case .clockIn(let jobId):
      Task {
        await viewModel.clockIn(jobId: jobId)
      }

    case .temporaryClockOut(let start, let end, let jobId):  // swiftlint:disable:this pattern_matching_keywords
      Task {
        do {
          try await viewModel.commitTemporaryClockOut(start: start, end: end, jobId: jobId)
          temporaryClockReviewSession = nil
        } catch {
          // The review sheet remains dismissed; the repository guard prevents an invalid shift.
        }
      }

    case .none:
      break
    }

    return true
  }

  // MARK: - Loading Skeleton View

  var loadingSkeletonView: some View {
    centeredDashboardCards {
      VStack(spacing: Spacing.lg) {
        TotalCard(
          gross: 0,
          net: nil,
          completedGross: 0,
          completedNet: nil,
          shiftCount: 0,
          plannedCount: 0,
          percentageChange: nil,
          taxEnabled: false,
          isElevated: false,
          isLoading: true
        )

        if viewModel.shouldShowDashboardClockButtons {
          clockButtonsSkeletonSection()
        }

        loadingRows
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(.commonLoading))
    }
  }

  private var loadingRows: some View {
    VStack(spacing: Spacing.sm) {
      PayrollCard(
        payrollDate: Date(),
        label: String(localized: .dashboardNextPayout),
        gross: 0,
        net: nil,
        tax: nil,
        taxEnabled: false,
        isLoading: true,
        isElevated: false
      )
      .frame(minHeight: usesFixedCardHeights ? payrollSectionMinHeight : nil, alignment: .top)

      EmptyShiftCard(isLoading: true, isElevated: false)
        .frame(minHeight: usesFixedCardHeights ? featuredSectionMinHeight : nil, alignment: .top)
    }
  }

  // MARK: - Error View

  func errorView(message: String) -> some View {
    ContentUnavailableView {
      Label(.dashboardLoadError, systemImage: "exclamationmark.triangle")
        .foregroundStyle(Color.tidexTextPrimary)
    } description: {
      Text(message)
        .foregroundStyle(Color.tidexTextSecondary)
    } actions: {
      Button(String(localized: .commonRetry)) {
        Task { await viewModel.loadDashboard() }
      }
      .tidexEmptyStateAction()
    }
    .padding(.bottom, MonthPickerLayout.totalBottomInset)
    .announcesToVoiceOver(String(localized: .dashboardLoadError))
  }
}

extension DashboardView {

  // MARK: - Countdown Configuration

  private struct CountdownState {
    let text: String
    let isActive: Bool
    let progress: Double
    let finalSeconds: Int?
  }

  private struct CountdownTarget {
    let shiftDate: String
    let startTime: String
    let endTime: String
  }

  /// Shift/event date and times to feed the countdown, if the featured item currently tracks one.
  private func countdownTarget(for data: DashboardData) -> CountdownTarget? {
    // swiftlint:disable:previous type_contents_order
    switch data.featuredItem {
    case .shift(let shift)
    where data.isViewingCurrentMonth && !data.featuredShiftIsBestShift:
      return CountdownTarget(
        shiftDate: shift.shiftDate, startTime: shift.startTime, endTime: shift.endTime)

    case .event(let event, _)
    where data.isViewingCurrentMonth && !data.featuredShiftIsBestShift && !event.is_all_day:
      guard let startTime = event.start_time, let endTime = event.end_time else { return nil }  // swiftlint:disable:this conditional_returns_on_newline line_length
      return CountdownTarget(
        shiftDate: event.start_date, startTime: startTime, endTime: endTime)

    default:
      return nil
    }
  }

  /// Countdown text/progress for the featured item at `now`, recomputed on every timeline tick.
  private func countdownState(for data: DashboardData, now: Date) -> CountdownState? {  // swiftlint:disable:this line_length type_contents_order
    guard let target = countdownTarget(for: data) else { return nil }  // swiftlint:disable:this conditional_returns_on_newline line_length

    let (text, isActive, progress) = CountdownFormatter.formatShiftCountdown(
      shiftDate: target.shiftDate,
      startTime: target.startTime,
      endTime: target.endTime,
      now: now
    )
    let finalSeconds = CountdownFormatter.finalCountdownSecondsForShift(
      shiftDate: target.shiftDate,
      startTime: target.startTime,
      endTime: target.endTime,
      now: now
    )
    return CountdownState(
      text: text, isActive: isActive, progress: progress, finalSeconds: finalSeconds)
  }

  private func featuredEventCountdownStatus(_ event: EventRow, now: Date)  // swiftlint:disable:this type_contents_order
    -> ShiftPreviewStatus
  {
    guard
      !event.is_all_day,
      let startTime = event.start_time,
      let endTime = event.end_time,
      let startDate = Date.fromDateAndTime(event.start_date, time: startTime),
      let endDate = Date.fromDateAndTime(event.end_date, time: endTime)
    else {
      return .upcoming
    }

    if now >= startDate, now < endDate {
      return .active
    }

    return now >= endDate ? .past : .upcoming
  }

  @ViewBuilder
  private func featuredEventFooter(_ event: EventRow, now: Date, state: CountdownState?)
    -> some View
  {  // swiftlint:disable:this type_contents_order
    if event.is_all_day {
      HStack(spacing: Spacing.xxxs) {
        Image(systemName: "calendar")
          .font(.tidexCaptionRegular)
          .foregroundStyle(Color.tidexTextSecondary)
          .accessibilityHidden(true)
        Text(.addShiftEventAllDay)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .frame(minHeight: 20)  // swiftlint:disable:this no_magic_numbers
    } else if let countdownText = state?.text {
      ShiftCountdownBadge(
        text: countdownText,
        status: featuredEventCountdownStatus(event, now: now),
        finalCountdownSeconds: state?.finalSeconds
      )
      .frame(minHeight: 20)  // swiftlint:disable:this no_magic_numbers
    } else {
      Color.clear.frame(height: Spacing.mlg)
    }
  }
}
