import AppIntents
import SwiftUI

extension ShiftDetailsSheet {

  // MARK: - Action Buttons

  var editOptionsSection: some View {
    VStack(spacing: Spacing.sm) {
      if canEditSupplements {
        inlineEditOptionButton(
          title: String(localized: .supplementsEditButton),
          systemImage: "slider.horizontal.3"
        ) {
          openSupplementsEditor()
        }
      }

      if canEditPauseWindows {
        inlineEditOptionButton(
          title: pauseEditorButtonTitle,
          systemImage: hasCustomPauseWindows ? "pencil.circle" : "plus.circle"
        ) {
          openPauseEditor()
        }
      }
    }
  }

  private func inlineEditOptionButton(
    title: String,
    systemImage: String,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      HStack(spacing: Spacing.xxxs) {
        Image(systemName: systemImage)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexBlueText)
          .accessibilityHidden(true)
        Text(title)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexBlueText)
      }
      .tidexActionLabel()
      .background(Color.tidexBlue.opacity(0.08), in: Capsule())
    }
    .buttonStyle(TidexPressStyle())
  }

  var stopRecurringButton: some View {
    DetailSheetActionButton(
      title: String(localized: .shiftsRecurringStopAfterDateButton),
      systemImage: "calendar.badge.minus",
      style: .secondary
    ) {
      showingStopRecurringConfirmation = true
    }
    .disabled(isStoppingRecurringAfterDate)
  }

  /// The parts that add up to the headline pay. The total itself lives in the header.
  var earningsSection: some View {
    VStack(spacing: Spacing.sm) {
      if showsPayBreakdownCard {
        EarningsBreakdownCard {
          payComponentRows
          taxRows
          totalRow
        }
      }

      if let context = shift.calculationContext {
        VStack(alignment: .leading, spacing: Spacing.xxs) {
          Text(
            .settingsPayReviewTaxDate(
              Date.fromISODateString(context.scheduledPayoutDate)?
                .formatted(.dateTime.day().month(.wide).year().calendar(.gregorian))
                ?? context.scheduledPayoutDate)
          )
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .frame(maxWidth: .infinity, alignment: .leading)
          if context.halfTaxApplied {
            Text(.settingsPayReviewHalfTax)
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexTextSecondary)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
        }
        .fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  @ViewBuilder
  private func breakDeductionSection(_ breakdown: BreakDeductionBreakdown) -> some View {
    VStack(spacing: Spacing.xs) {
      let canExpand = breakdown.parts.count > 1

      if canExpand {
        Button {
          impactHaptic.impactOccurred()
          toggleBreakDeduction()
        } label: {
          breakDeductionTotalRow(breakdown, showsChevron: true)
        }
        .buttonStyle(TidexPressStyle())
        .accessibilityLabel(breakDeductionLabel)
        .accessibilityValue(
          expansionValue(
            "−\(formatCurrency(breakdown.totalAmount))", isExpanded: isBreakDeductionExpanded)
        )
        .accessibilityHint(Text(.shiftsBreakDeductionExpandAccessibilityHint))
      } else {
        breakDeductionTotalRow(breakdown, showsChevron: false)
      }

      if canExpand, isBreakDeductionExpanded {
        VStack(spacing: Spacing.xs) {
          ForEach(breakdown.parts) { part in breakDeductionPartView(part) }

          Text(breakDeductionExplanation)
            .font(.tidexCaptionRegular)
            .foregroundStyle(Color.tidexTextMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, Spacing.xxxs)
        }
        .padding(.top, Spacing.xxxs)
      }
    }
  }

  private func toggleBreakDeduction() {
    MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
      isBreakDeductionExpanded.toggle()
    }
  }

  @ViewBuilder
  private var payComponentRows: some View {
    if hasEarningsBreakdown {
      earningsRow(
        label: String(localized: .shiftsBasePay),
        value: formatCurrency(displayedBasePay)
      )

      if hasSupplementBreakdown {
        Divider()
        supplementBreakdownSection
      }

      if hasOvertimeBreakdown {
        Divider()
        overtimeBreakdownSection
      }

      if shouldShowBreakDeductionRow, let breakdown = breakDeductionBreakdown {
        Divider()
        breakDeductionSection(breakdown)
      }
    }
  }

  @ViewBuilder
  private var taxRows: some View {
    if showTaxBreakdown {
      if hasEarningsBreakdown {
        Divider()
      }

      earningsRow(
        label: String(localized: .shiftsGrossPay),
        value: formatCurrency(shift.grossPay)
      )

      Divider()

      earningsRow(
        label: String(localized: .shiftsTaxDeduction),
        value: "−\(formatCurrency(shift.taxAmount))",
        valueColor: .tidexError
      )
    }
  }

  /// What the rows above add up to, the pay in the header, under a heavier line.
  private var totalRow: some View {
    VStack(spacing: Spacing.sm) {
      Rectangle()
        .fill(Color.tidexBorder)
        .frame(height: 2)
        .accessibilityHidden(true)
      TidexValueRow {
        Text(verbatim: "= \(String(localized: headlinePayLabel))")
          .font(.tidexHeadline)
          .foregroundStyle(Color.tidexTextPrimary)
      } value: {
        Text(formatCurrency(headlinePay))
          .font(.tidexHeadline)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("shift-details.total-pay")
    }
  }

  private func breakDeductionTotalRow(
    _ breakdown: BreakDeductionBreakdown,
    showsChevron: Bool
  ) -> some View {
    EarningsDisclosureRow(
      title: Text(breakDeductionLabel), amount: "−\(formatCurrency(breakdown.totalAmount))",
      isExpanded: showsChevron ? isBreakDeductionExpanded : nil, amountColor: .tidexError
    )
  }

  @ViewBuilder
  private func breakDeductionPartView(_ part: BreakDeductionPart) -> some View {
    switch part.kind {
    case .base:
      breakDeductionBasePayCard(part)

    case .supplement:
      breakDeductionSupplementCard(part)
    }
  }

  private func breakDeductionBasePayCard(_ part: BreakDeductionPart) -> some View {
    EarningsBreakDeductionDetailCard(
      title: String(localized: .shiftsBreakDeductionPartBasePay),
      amount: "−\(formatCurrency(part.amount))",
      detailTitle: String(localized: .shiftsBreakDeduction),
      detailValue: part.rate.map { "\(formatHoursValue(part.hours)) × \(formatRate($0))" }
        ?? formatHoursValue(part.hours)
    )
  }

  @ViewBuilder
  private func breakDeductionSupplementCard(_ part: BreakDeductionPart) -> some View {
    if let segment = part.supplementSegment {
      EarningsBreakDeductionDetailCard(
        title: String(
          localized: segment.isWageAddition
            ? .shiftsWageAddition : .shiftsBreakDeductionPartSupplement),
        amount: "−\(formatCurrency(part.amount))",
        detailTitle: segment.isWageAddition
          ? String(localized: .shiftsBreakDeduction) : segmentTimeRange(segment),
        detailValue: "\(formatHoursValue(part.hours)) × \(formatRate(segment.rate))",
        forcesLeftToRight: true
      )
    } else {
      TidexValueRow {
        Text(.shiftsBreakDeductionPartSupplement)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
      } value: {
        Text("\(formatHoursValue(part.hours)) / −\(formatCurrency(part.amount))")
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
      }
    }
  }

  /// Supplement breakdown showing each time period with supplements
  @ViewBuilder
  private var supplementBreakdownSection: some View {
    VStack(spacing: Spacing.sm) {
      let canExpand = !supplementSegments.isEmpty

      if canExpand {
        Button {
          impactHaptic.impactOccurred()
          MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
            isSupplementBreakdownExpanded.toggle()
          }
        } label: {
          supplementTotalRow(showsChevron: true)
        }
        .buttonStyle(TidexPressStyle())
        .accessibilityLabel(Text(.shiftsTotalSupplement))
        .accessibilityValue(
          expansionValue(
            formatCurrency(displayedSupplementPay), isExpanded: isSupplementBreakdownExpanded)
        )
        .accessibilityHint(Text(.shiftsAccessibilityExpandHint))
      } else {
        supplementTotalRow(showsChevron: false)
      }

      if canExpand, isSupplementBreakdownExpanded {
        ForEach(supplementSegments) { segment in
          supplementSegmentRow(segment)
        }
      }
    }
  }

  private func supplementTotalRow(showsChevron: Bool) -> some View {
    EarningsDisclosureRow(
      title: Text(.shiftsTotalSupplement), amount: formatCurrency(displayedSupplementPay),
      isExpanded: showsChevron ? isSupplementBreakdownExpanded : nil,
      isCustomized: hasCustomSupplements
    )
  }

  /// Overtime breakdown showing periods where weekly overtime applied.
  @ViewBuilder
  private var overtimeBreakdownSection: some View {
    VStack(spacing: Spacing.sm) {
      let canExpand = !overtimeSegments.isEmpty

      if canExpand {
        Button {
          impactHaptic.impactOccurred()
          MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
            isOvertimeBreakdownExpanded.toggle()
          }
        } label: {
          overtimeTotalRow(showsChevron: true)
        }
        .buttonStyle(TidexPressStyle())
        .accessibilityLabel(Text(.shiftsOvertimeLabel))
        .accessibilityValue(
          expansionValue(
            formatCurrency(displayedOvertimePay), isExpanded: isOvertimeBreakdownExpanded)
        )
        .accessibilityHint(Text(.shiftsAccessibilityExpandHint))
      } else {
        overtimeTotalRow(showsChevron: false)
      }

      if canExpand, isOvertimeBreakdownExpanded {
        ForEach(overtimeSegments) { segment in
          overtimeSegmentRow(segment)
        }
      }
    }
  }

  private func overtimeTotalRow(showsChevron: Bool) -> some View {
    EarningsDisclosureRow(
      title: Text(.shiftsOvertimeLabel), amount: formatCurrency(displayedOvertimePay),
      isExpanded: showsChevron ? isOvertimeBreakdownExpanded : nil
    )
  }

  /// A single supplement segment row showing time range, hours × rate, and amount
  @ViewBuilder
  private func supplementSegmentRow(_ segment: SupplementSegment) -> some View {
    EarningsSupplementBreakdownDetailCard(
      title: segment.isWageAddition ? String(localized: .shiftsWageAddition) : nil,
      timeRange: segment.isWageAddition ? nil : segmentTimeRange(segment),
      hoursAndRate: "\(formatHoursValue(segment.actualHours)) × \(formatRate(segment.rate))",
      amount: formatCurrency(segment.amount)
    )
  }

  @ViewBuilder
  private func overtimeSegmentRow(_ segment: SupplementSegment) -> some View {
    EarningsSupplementBreakdownDetailCard(
      title: String(localized: .shiftsOvertimeLabel),
      timeRange: segmentTimeRange(segment),
      hoursAndRate: "\(formatHoursValue(segment.actualHours)) × \(formatRate(segment.rate))",
      amount: formatCurrency(segment.amount)
    )
  }

  /// Spoken amount followed by whether the row's details are showing.
  private func expansionValue(_ amount: String, isExpanded: Bool) -> Text {
    let state =
      isExpanded
      ? String(localized: .settingsAccessibilityExpanded)
      : String(localized: .settingsAccessibilityCollapsed)
    return Text(verbatim: "\(amount), \(state)")
  }

  /// Format hours value (e.g., "2.50 t")
  private func formatHoursValue(_ hours: Double) -> String {
    ShiftCardFormatter.formattedHours(hours, locale: .appLocale)
  }

  func formatPauseWindow(_ window: PauseWindow) -> String {
    "\(window.start) – \(ShiftCardFormatter.closingTime(window.end))"
  }

  func durationMinutes(for window: PauseWindow) -> Int {
    let start = minutes(for: window.start)
    var end = minutes(for: window.end)
    if end <= start {
      end += 24 * 60
    }
    return end - start
  }

  func minutes(for hhmm: String) -> Int {
    let parts = hhmm.split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2 else {
      return 0
    }
    return (parts[0] * 60) + parts[1]
  }

  private func segmentTimeRange(_ segment: SupplementSegment) -> String {
    let range = segment.timeRange
    guard layoutDirection == .rightToLeft else {
      return range
    }
    let parts = range.components(separatedBy: " – ")
    if parts.count == 2 {
      return "\(parts[1]) – \(parts[0])"
    }
    return range
  }

  @ViewBuilder
  private func earningsRow(
    label: String,
    value: String,
    valueColor: Color = .tidexTextPrimary
  ) -> some View {
    EarningsBreakdownCard<EmptyView>.Row(
      label: label,
      value: value,
      valueColor: valueColor
    )
  }

  /// Footer showing when the shift was added and, when applicable, last edited.
  @ViewBuilder
  func shiftTimestampFooter(createdAt: Date?, updatedAt: Date?) -> some View {
    if let createdAt {
      VStack(spacing: Spacing.xxs) {
        Text(String(localized: .shiftsAdded) + " " + formattedShiftTimestamp(createdAt))

        if let updatedAt, !timestampsMatch(createdAt, updatedAt) {
          Text(String(localized: .shiftsLastEdited) + " " + formattedShiftTimestamp(updatedAt))
        }
      }
      .font(.tidexCaptionRegular)
      .foregroundStyle(Color.tidexTextMuted)
      .frame(maxWidth: .infinity)
      .padding(.top, Spacing.xs)
    } else if let updatedAt {
      Text(String(localized: .shiftsLastEdited) + " " + formattedShiftTimestamp(updatedAt))
        .font(.tidexCaptionRegular)
        .foregroundStyle(Color.tidexTextMuted)
        .frame(maxWidth: .infinity)
        .padding(.top, Spacing.xs)
    }
  }

  private func timestampsMatch(_ lhs: Date, _ rhs: Date) -> Bool {
    abs(lhs.timeIntervalSince(rhs)) < 1
  }

  /// Format shift metadata dates with relative or absolute formatting.
  private func formattedShiftTimestamp(_ date: Date) -> String {
    let calendar = Calendar.gregorianCurrent
    let now = Date()

    // If within the last 7 days, use relative formatting
    if let daysAgo = calendar.dateComponents([.day], from: date, to: now).day, daysAgo < 7 {
      let formatter = RelativeDateTimeFormatter()
      formatter.unitsStyle = .full
      return formatter.localizedString(for: date, relativeTo: now)
    }
    // Otherwise use a short date format
    let formatter = DateFormatter()  // swiftlint:disable:this explicit_type_interface
    formatter.locale = Locale.appLocale
    formatter.dateStyle = .medium
    formatter.timeStyle = .none
    return formatter.string(from: date)
  }

  // MARK: - Formatting

  func formatCurrency(_ amount: Double) -> String {
    CurrencyConfig.format(amount, currency: currency)
  }

  func formatRate(_ rate: Double) -> String {
    CurrencyConfig.formatRate(rate, currency: currency)
  }

  var viewerUserId: String? {
    coordinator.getCurrentUserId()
  }

  var canSendShiftSnapshots: Bool {
    FriendsMessagingCapabilities.shared.canSendShiftSnapshots
  }

  func makeShiftSnapshotDraft(for recipient: ShareRecipient) throws
    -> ComposerShiftSnapshotDraft
  {
    switch snapshotShareContext {
    case .own:
      guard let viewerUserId else {
        throw FriendsMessagingServiceError.notAuthenticated
      }
      return OwnShiftSnapshotBuilder(
        shift: shift,
        jobName: jobName,
        jobColorHex: jobColorHex,
        currency: currency,
        ownerUserId: viewerUserId,
        ownerDisplayName: coordinator.userDisplayName,
        ownerAvatarUrl: coordinator.userAvatarUrl
      )
      .build(for: recipient)

    case .shared(let owner):
      return SharedShiftSnapshotBuilder(
        shift: shift,
        jobName: jobName,
        jobColorHex: jobColorHex,
        currency: currency,
        owner: owner
      )
      .build()
    }
  }
}
