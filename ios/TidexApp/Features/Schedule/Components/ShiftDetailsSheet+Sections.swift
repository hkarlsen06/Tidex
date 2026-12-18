import AppIntents
import SwiftUI

extension ShiftDetailsSheet {

  // MARK: - Sections

  /// Summary card: when, how long and how much, visible at the medium detent.
  var headerSection: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      headerTimeSummary

      if showsEarningsDetails {
        Divider()
        headerPaySummary
      }
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.xxl)
        .fill(Color.tidexSurfacePrimary)
    )
  }

  private var headerTimeSummary: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      dateAndWorkplace

      Text(formattedTimeRange)
        .font(.tidexAmountLarge)
        .foregroundStyle(Color.tidexTextPrimary)
        .lineLimit(dynamicTypeSize.isAccessibilitySize ? nil : 1)
        .minimumScaleFactor(dynamicTypeSize.isAccessibilitySize ? 1 : 0.7)
        .environment(\.layoutDirection, .leftToRight)

      HStack(spacing: Spacing.sm) {
        Text(formattedHours)

        if isVirtualShift {
          Label(.shiftsRecurringShift, systemImage: "repeat")
        }
      }
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)

      if let sharedTime {
        otherClockRow(sharedTime)
      }
    }
    .monospacedDigit()
    .accessibilityElement(children: .combine)
  }

  private var dateAndWorkplace: some View {
    TidexValueRow {
      Text(formattedDate)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    } value: {
      if let jobName, !jobName.isEmpty {
        WorkplaceNameText(
          name: jobName,
          colorHex: jobColorHex,
          font: .tidexFootnoteMedium,
          fallbackBadgeColor: .tidexBlue,
          lineLimit: dynamicTypeSize.isAccessibilitySize ? nil : 2
        )
      }
    }
  }

  private func otherClockRow(_ sharedTime: SharedShiftTimeContext) -> some View {
    TidexValueRow {
      Text(
        sharedTime.display == .viewer ? .friendTime(sharedTime.friendName) : .sharingTimeYourTime
      )
      .foregroundStyle(Color.tidexTextSecondary)
    } value: {
      Text(sharedTime.otherTimeRange())
        .foregroundStyle(Color.tidexTextPrimary)
        .environment(\.layoutDirection, .leftToRight)
    }
    .font(.tidexFootnote)
    .padding(.top, Spacing.xs)
    .overlay(alignment: .top) { Divider() }
    .padding(.top, Spacing.xxs)
  }

  private var headerPaySummary: some View {
    TidexValueRow {
      Text(headlinePayLabel)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    } value: {
      Text(formatCurrency(headlinePay))
        .font(.tidexLargeTitle)
        .foregroundStyle(Color.tidexTextPrimary)
    }
    .accessibilityElement(children: .combine)
  }

  var noteSection: some View {
    detailCard {
      detailRow(
        DetailRowItem(
          id: "note",
          systemImage: "note.text",
          title: displayedNote ?? String(localized: .shiftsDetailsNotePlaceholder),
          titleColor: displayedNote == nil ? .tidexTextSecondary : .tidexTextPrimary,
          action: onUpdate == nil ? nil : { beginNoteEditing() }
        )
      )
      .accessibilityHint(onUpdate == nil ? Text(verbatim: "") : Text(.shiftsDetailsNoteEdit))
    }
  }

  // MARK: - Detail Rows

  private struct DetailRowItem: Identifiable {
    let id: String
    let systemImage: String
    let title: String
    var titleColor: Color = .tidexTextPrimary
    var subtitle: String?
    var value: String?
    var action: (() -> Void)?
  }

  /// Secondary settings and navigation, one tappable row each.
  private var detailRowItems: [DetailRowItem] {
    var items: [DetailRowItem] = []

    if shouldShowBreakSection {
      items.append(
        DetailRowItem(
          id: "break",
          systemImage: "pause.circle",
          title: String(localized: .shiftsDetailsBreakRow),
          subtitle: breakRowSubtitle,
          value: deductedPauseMinutes > 0
            ? "\(deductedPauseMinutes) \(String(localized: .commonMinutesShort))" : nil,
          action: canEditPauseWindows ? { openPauseEditor() } : nil
        ))
    }

    if canEditSupplements {
      items.append(
        DetailRowItem(
          id: "supplements",
          systemImage: "slider.horizontal.3",
          title: String(localized: .settingsPayEditorSupplementsTitle),
          action: openSupplementsEditor
        ))
    }

    if snapshotShareContext == .own {
      items.append(
        DetailRowItem(
          id: "pay-settings",
          systemImage: "gearshape",
          title: String(localized: .settingsPayReviewOpen),
          action: { showingPaySettings = true }
        ))
    }

    if canManageRecurring, let recurringId = shift.shift.recurring_id {
      items.append(
        DetailRowItem(
          id: "manage-recurring",
          systemImage: "repeat",
          title: String(localized: .shiftsRecurringManageButton),
          action: {
            // The caller nils out the item binding that presents this sheet and queues
            // the recurring editor to open once the dismiss animation finishes.
            onEditRecurring?(recurringId)
          }
        ))
    }

    if showsCalendarSubscriptionCTA {
      items.append(
        DetailRowItem(
          id: "calendar",
          systemImage: "calendar.badge.clock",
          title: String(localized: .calendarSubscriptionDetailCta),
          action: { showingCalendarSubscriptionConfirmation = true }
        ))
    }

    return items
  }

  func openPauseEditor() {
    impactHaptic.impactOccurred()
    showingPauseEditor = true
  }

  func openSupplementsEditor() {
    guard !isSaving else { return }
    impactHaptic.impactOccurred()
    showingSupplementsEditor = true
  }

  private var breakRowSubtitle: String? {
    if !displayedPauseWindows.isEmpty {
      return displayedPauseWindows.map(formatPauseWindow).formatted(
        .list(type: .and, width: .narrow))
    }
    return canEditPauseWindows ? pauseEditorButtonTitle : nil
  }

  var detailRowsSection: some View {
    detailCard {
      ForEach(Array(detailRowItems.enumerated()), id: \.element.id) { index, item in
        if index > 0 {
          Divider()
            .padding(.leading, Spacing.md + Spacing.iconSize + Spacing.sm)
        }
        detailRow(item)
      }
    }
  }

  private func detailCard<Content: View>(@ViewBuilder content: () -> Content) -> some View {
    VStack(spacing: 0, content: content)
      .background(
        RoundedRectangle(cornerRadius: CornerRadius.xxl)
          .fill(Color.tidexSurfacePrimary)
      )
  }

  @ViewBuilder
  private func detailRow(_ item: DetailRowItem) -> some View {
    if let action = item.action {
      Button(action: action) {
        detailRowContent(item)
      }
      .buttonStyle(TidexPressStyle())
    } else {
      detailRowContent(item)
        .accessibilityElement(children: .combine)
    }
  }

  private func detailRowContent(_ item: DetailRowItem) -> some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: item.systemImage)
        .font(.tidexBody)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .foregroundStyle(Color.tidexTextSecondary)
        .frame(width: Spacing.iconSize)
        .accessibilityHidden(true)

      detailLabels(item)

      if item.action != nil {
        Image(systemName: "chevron.right")
          .font(.tidexCaption)
          .foregroundStyle(Color.tidexTextMuted)
          .flipsForRightToLeftLayoutDirection(true)
          .accessibilityHidden(true)
      }
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.sm)
    .frame(minHeight: 44)
    .contentShape(Rectangle())
  }

  private func detailLabels(_ item: DetailRowItem) -> some View {
    TidexValueRow {
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(item.title)
          .font(.tidexBodyMedium)
          .foregroundStyle(item.titleColor)
        if let subtitle = item.subtitle {
          Text(subtitle)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(minWidth: 0, idealWidth: 0, maxWidth: .infinity, alignment: .leading)
        }
      }
    } value: {
      if let value = item.value {
        Text(value)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextSecondary)
      }
    }
    .multilineTextAlignment(.leading)
  }

  // MARK: - Editable Time Section

  var editableTimeSection: some View {
    VStack(spacing: Spacing.md) {
      DatePicker(
        String(localized: .shiftsDate), selection: $editedDate, displayedComponents: .date
      )
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextSecondary)
      .tint(.tidexBlueText)

      Divider()

      // Time range picker (numeric keyboard input)
      TimeRangePicker(
        startTime: $editedStartTime,
        endTime: $editedEndTime,
        focusedFieldBinding: $focusedTimeField
      )

      if isCrossMidnightShift {
        editHint(.shiftsCrossMidnightInfo, systemImage: "moon.fill")
      }

      if isVirtualShift {
        editHint(.shiftsVirtualConversionInfo, systemImage: "info.circle")
      }
    }
    .padding(Spacing.md)
    .background(
      RoundedRectangle(cornerRadius: CornerRadius.xxl)
        .fill(Color.tidexSurfacePrimary)
    )
  }

  private func editHint(_ text: LocalizedStringResource, systemImage: String) -> some View {
    Label(text, systemImage: systemImage)
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
  }

  var noteEditorSection: some View {
    VStack(spacing: Spacing.md) {
      HStack(alignment: .center, spacing: Spacing.sm) {
        Image(systemName: "note.text")
          .foregroundStyle(Color.tidexTextSecondary)
          .accessibilityHidden(true)

        Text(.shiftsDetailsNoteTitle)
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexTextSecondary)

        Spacer()
      }

      TextField(
        tidexPrompt: String(localized: .shiftsDetailsNotePlaceholder),
        text: noteBinding,
        axis: .vertical
      )
      .focused($isNoteFieldFocused)
      .textFieldStyle(.plain)
      .font(.tidexBodyMedium)
      .foregroundStyle(Color.tidexTextPrimary)
      .lineLimit(3...8)
      .frame(maxWidth: .infinity, minHeight: 120, alignment: .topLeading)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.md)
      .background(
        RoundedRectangle(cornerRadius: CornerRadius.field)
          .fill(Color.tidexSurfacePrimary)
      )
      .tidexFieldOutline(isFocused: isNoteFieldFocused)
    }
  }

  /// Whether the edited times represent a cross-midnight shift
  private var isCrossMidnightShift: Bool {
    guard let start = editedStartTime, let end = editedEndTime else {
      return false
    }
    let startStr = formatTimeToString(start)
    let endStr = formatTimeToString(end)
    return endStr <= startStr && endStr != "00:00"
  }

}

extension ShiftDetailsSheet {

  /// With no note, an editable shift still shows the row as a way to add one.
  private var shouldShowNoteSection: Bool {
    displayedNote != nil || onUpdate != nil
  }

  private var shouldShowEarningsSection: Bool {
    showsEarningsDetails && (showsPayBreakdownCard || shift.calculationContext != nil)
  }

  @ViewBuilder
  var viewModeSections: some View {
    if shouldShowNoteSection {
      noteSection
    }

    if shouldShowEarningsSection {
      earningsSection
    }

    if !detailRowItems.isEmpty {
      detailRowsSection
    }

    if canStopRecurring {
      stopRecurringButton
    }

    // Added/edited timestamps (only for non-virtual shifts)
    if !isVirtualShift {
      shiftTimestampFooter(createdAt: shift.createdAt, updatedAt: shift.updatedAt)
    }
  }
}
