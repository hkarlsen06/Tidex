import SwiftUI

/// Celebration sheet shown after a shift completes or on payday, presented as a growing bottom sheet
struct CelebrationOverlay: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverEnabled
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.horizontalSizeClass) private var horizontalSizeClass
  @Environment(\.verticalSizeClass) private var verticalSizeClass
  @Environment(\.dismiss) private var dismiss

  let data: CelebrationData

  @State private var displayedAmount: Double
  @State private var showCard = false
  @State private var sheetDetent: PresentationDetent

  private static let compactContentHeight: CGFloat = 252
  private static let messageExtraHeight: CGFloat = 64
  private static let cardExtraHeight: CGFloat = 156

  private static let compactDetent: PresentationDetent = .height(compactContentHeight)

  private var expandedDetent: PresentationDetent {
    .height(
      Self.compactContentHeight + Self.messageExtraHeight
        + (data.featuredShift == nil ? 0 : Self.cardExtraHeight))
  }

  private var isPayday: Bool {
    data.message == .payday
  }

  private var isMonthRecord: Bool {
    data.message == .bestShiftThisMonth
  }

  private var messageText: LocalizedStringResource {
    switch data.message {
    case .firstShiftThisMonth: .celebrationMessageFirstShift
    case .bestShiftThisMonth: .celebrationMessageBestShift
    case .greatJob: .celebrationGreatJob
    case .niceWork: .celebrationMessageNiceWork
    case .wellEarned: .celebrationMessageWellEarned
    case .keepItUp: .celebrationMessageKeepItUp
    case .payday: .celebrationPaydayMessage
    }
  }

  init(data: CelebrationData) {
    self.data = data
    let animateFromValue: Double
    if let animateFrom = data.animateFrom {
      animateFromValue = animateFrom
    } else if abs(data.previousDisplayValue - data.newDisplayValue) <= 0.01 {
      animateFromValue = 0
    } else {
      animateFromValue = data.previousDisplayValue
    }
    _displayedAmount = State(initialValue: animateFromValue)
    _sheetDetent = State(initialValue: Self.compactDetent)
  }

  private var contentMaxWidth: CGFloat {
    horizontalSizeClass == .regular ? AdaptiveMaxWidth.tabContent : .infinity
  }

  private var usesFullHeight: Bool {
    dynamicTypeSize >= .xxLarge || verticalSizeClass == .compact
  }

  /// Skips the timed reveal for people who use Reduce Motion or VoiceOver.
  private var skipsReveal: Bool {
    reduceMotion || voiceOverEnabled
  }

  private var detentSelection: Binding<PresentationDetent> {
    if usesFullHeight { return .constant(.large) }
    return skipsReveal ? .constant(expandedDetent) : $sheetDetent
  }

  private var detents: Set<PresentationDetent> {
    if usesFullHeight { return [.large] }
    return skipsReveal ? [expandedDetent] : [Self.compactDetent, expandedDetent]
  }

  var body: some View {
    ScrollView {
      content
    }
    .defaultScrollAnchor(usesFullHeight ? .center : .top, for: .alignment)
    .scrollBounceBehavior(.basedOnSize)
    .safeAreaInset(edge: .bottom, spacing: 0) {
      PrimaryButton(title: String(localized: .celebrationContinue)) {
        dismiss()
      }
      .frame(maxWidth: contentMaxWidth)
      .tidexContainerMargins()
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity)
      .background(Color.tidexBackground)
    }
    .onAppear { Haptics.play(.success) }
    .task(id: skipsReveal) { await reveal() }
    .userCurrency(data.currency)
    .presentationDetents(detents, selection: detentSelection)
    .presentationDragIndicator(.visible)
    .presentationBackground(Color.tidexBackground)
  }

  private func reveal() async {
    guard !showCard else { return }
    if !skipsReveal {
      do { try await Task.sleep(for: .seconds(0.5)) } catch { return }
      withAnimation(.spring(duration: 1.0, bounce: 0)) {
        displayedAmount = data.newDisplayValue
      }
      do { try await Task.sleep(for: .seconds(1.5)) } catch { return }
    }
    MotionTokens.animate(.emphasis, reduceMotion: skipsReveal) {
      displayedAmount = data.newDisplayValue
      showCard = true
      sheetDetent = expandedDetent
    }
    AccessibilityNotification.LayoutChanged().post()
  }

  private var content: some View {
    VStack(spacing: Spacing.lg) {
      header
      if showCard || skipsReveal {
        VStack(spacing: Spacing.md) {
          if let featuredShift = data.featuredShift {
            FeaturedShiftCard(
              shift: featuredShift,
              isToday: false,
              isBestShift: isMonthRecord,
              countdownText: nil,
              progress: nil,
              showIncreaseHighlight: true,
              showFooter: isMonthRecord
            )
            .userCurrency(data.featuredShiftCurrency ?? data.currency)
          }

          Text(messageText)
            .font(.tidexHeadline)
            .foregroundStyle(Color.tidexTextPrimary)
            .multilineTextAlignment(.center)
        }
        .transition(MotionTokens.transition(.pageTransition, reduceMotion: skipsReveal))
      }
    }
    .frame(maxWidth: contentMaxWidth)
    .tidexContainerMargins()
    .padding(.top, Spacing.lg)
    .padding(.bottom, Spacing.xs)
    .frame(maxWidth: .infinity)
  }

  private var header: some View {
    let amount = skipsReveal ? data.newDisplayValue : displayedAmount
    let largeText = dynamicTypeSize.isAccessibilitySize
    return VStack(spacing: Spacing.xs) {
      Text(isPayday ? .celebrationPaydayTitle : .celebrationYouEarned)
        .font(.tidexHeadline)
        .foregroundStyle(Color.tidexTextSecondary)
        .accessibilityAddTraits(.isHeader)

      Text(CurrencyConfig.format(amount, currency: data.currency))
        .font(largeText ? .tidexAmountLarge : .tidexHeroAmount)
        .monospacedDigit()
        .foregroundStyle(Color.tidexBlueText)
        .minimumScaleFactor(largeText ? 0.75 : 0.4)
        .lineLimit(largeText ? nil : 1)
        .contentTransition(skipsReveal ? .identity : .numericText(value: amount))
        .accessibilityLabel(CurrencyConfig.format(data.newDisplayValue, currency: data.currency))

      Text(isPayday ? .celebrationPaydaySubtitle : .celebrationSoFarThisMonth)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .multilineTextAlignment(.center)
    .fixedSize(horizontal: false, vertical: true)
  }
}

// MARK: - Preview

private let previewCelebrationData = CelebrationData(
  previousDisplayValue: 12_000,
  newDisplayValue: 14_500,
  featuredShift: ShiftWithComputations(
    shift: ShiftRow(
      id: "preview",
      user_id: nil,
      shift_date: "2025-02-03",
      start_time: "09:00",
      end_time: "17:00",
      custom_supplements: nil,
      created_at: nil
    ),
    computed: ShiftComputed(
      id: "preview",
      durationHours: 8,
      paidHours: 7.5,
      basePay: 1_200,
      supplementPay: 300,
      gross: 1_500,
      wagePeriods: [],
      originalWagePeriods: [],
      breakAudit: BreakAudit(method: .none, thresholdHours: 0, deductedHours: 0, notes: [])
    ),
    taxEnabled: false,
    taxPercentage: 0
  ),
  completedShiftCount: 1,
  currency: "kr",
  animateFrom: 12_000,
  message: .bestShiftThisMonth
)

private struct CelebrationOverlayPreview: View {
  @State private var isPresented = true

  var body: some View {
    Color.tidexBackground
      .ignoresSafeArea()
      .sheet(isPresented: $isPresented) {
        CelebrationOverlay(data: previewCelebrationData)
      }
  }
}

#Preview {
  CelebrationOverlayPreview()
}
