import SwiftUI

// MARK: - Break Deduction Section

/// Section for configuring break deduction settings
struct BreakDeductionSection: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Binding var enabled: Bool
  @Binding var method: BreakMethod
  @Binding var thresholdHours: Double
  @Binding var deductionMinutes: Int
  /// Minutes after the shift starts when a `.fixedOffset` break begins.
  @Binding var offsetMinutes: Int
  @State private var isAdvancedExpanded = false

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      // Section header with toggle
      Toggle(isOn: $enabled) {
        Text(.settingsPayEditorBreakTitle)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexTextPrimary)
      }
      .tint(.tidexBrandPrimary)

      Text(.settingsPayEditorBreakDescription)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)

      // Settings (only shown when enabled)
      if enabled {
        VStack(spacing: Spacing.md) {
          Text(
            .settingsPayReviewBreakSummary(
              formatDeduction(deductionMinutes), formatThreshold(thresholdHours))
          )
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .frame(maxWidth: .infinity, alignment: .leading)
          .fixedSize(horizontal: false, vertical: true)

          advancedMethodDisclosure
        }
        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      }
    }
    .motionAnimation(.feedback, value: enabled, reduceMotion: reduceMotion)
    .onAppear {
      normalizeMethodIfNeeded()
    }
    .onChange(of: enabled) { _, isEnabled in
      guard isEnabled else { return }
      normalizeMethodIfNeeded()
    }
  }

  // MARK: - Break Method Picker

  @ViewBuilder
  private var advancedMethodDisclosure: some View {
    VStack(alignment: .leading, spacing: 0) {
      advancedMethodToggle

      if isAdvancedExpanded {
        VStack(alignment: .leading, spacing: Spacing.sm) {
          thresholdInput

          deductionInput

          breakMethodPicker

          if method == .fixedOffset {
            offsetInput
          }

          Text(.settingsPayEditorBreakMethodGuidance)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, Spacing.sm)
        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      }
    }
  }

  private var advancedMethodToggle: some View {
    Button {
      MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
        isAdvancedExpanded.toggle()
      }
    } label: {
      HStack(spacing: Spacing.xs) {
        VStack(alignment: .leading, spacing: Spacing.micro) {
          Text(.settingsPayEditorBreakAdvanced)
            .font(.tidexLabel)
            .foregroundStyle(Color.tidexTextPrimary)

          Text(methodTitle(for: method))
            .font(.tidexCaptionRegular)
            .foregroundStyle(Color.tidexTextSecondary)
        }

        Spacer()

        Image(systemName: "chevron.down")
          .font(.tidexCaption)
          .foregroundStyle(Color.tidexTextMuted)
          .rotationEffect(.degrees(isAdvancedExpanded ? 180 : 0))
          .accessibilityHidden(true)
      }
      .padding(Spacing.sm)
      .background(
        RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous)
          .fill(Color.tidexSurfaceSecondary)
      )
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityValue(
      isAdvancedExpanded
        ? Text(.settingsAccessibilityExpanded) : Text(.settingsAccessibilityCollapsed)
    )
    .accessibilityIdentifier("pay-settings.break-method")
    .sensoryFeedback(.impact(weight: .light), trigger: isAdvancedExpanded)
  }

  @ViewBuilder
  private var breakMethodPicker: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayEditorBreakMethod)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      VStack(spacing: Spacing.xxxs) {
        ForEach(selectableBreakMethods, id: \.self) { breakMethod in
          BreakMethodRow(
            method: breakMethod,
            isSelected: method == breakMethod,
            action: {
              MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
                method = breakMethod
              }
            }
          )
        }
      }
    }
    .sensoryFeedback(.selection, trigger: method)
  }

  // MARK: - Threshold Input

  @ViewBuilder
  private var thresholdInput: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayEditorBreakThreshold)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      inputLayout {
        Text(formatThreshold(thresholdHours))
          .monospacedDigit()
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexTextPrimary)
          .frame(maxWidth: .infinity, alignment: .leading)

        Stepper(
          "", value: $thresholdHours, in: PayLimits.breakThresholdHours.closed,
          step: PayLimits.breakThresholdHours.step
        )
        .labelsHidden()
        .accessibilityLabel(Text(.settingsPayEditorBreakThreshold))
        .accessibilityValue(formatThreshold(thresholdHours))
        .accessibilityIdentifier("pay-settings.break-threshold")
      }
      .padding(Spacing.sm)
      .background(Color.tidexSurfaceSecondary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
    }
  }

  private func formatThreshold(_ hours: Double) -> String {
    if hours == floor(hours) {
      return String(localized: .settingsPayBreakHours(Int32(Int(hours))))
    }
    let formatter = NumberFormatter()  // swiftlint:disable:this explicit_type_interface
    formatter.numberStyle = .decimal
    formatter.minimumFractionDigits = 1
    formatter.maximumFractionDigits = 1
    formatter.locale = Locale(identifier: Locale.current.identifier)
    let formatted = formatter.string(from: NSNumber(value: hours)) ?? "\(hours)"  // swiftlint:disable:this explicit_type_interface legacy_objc_type line_length
    return String(localized: .settingsPayBreakHoursDecimal(formatted))
  }

  // MARK: - Offset Input

  @ViewBuilder
  private var offsetInput: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayEditorBreakOffset)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      inputLayout {
        Text(formatOffset(offsetMinutes))
          .monospacedDigit()
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexTextPrimary)
          .frame(maxWidth: .infinity, alignment: .leading)

        Stepper(
          "", value: $offsetMinutes, in: PayLimits.breakOffsetMinutes.minutes,
          step: PayLimits.breakOffsetMinutes.minuteStep
        )
        .labelsHidden()
        .accessibilityLabel(Text(.settingsPayEditorBreakOffset))
        .accessibilityValue(formatOffset(offsetMinutes))
      }
      .padding(Spacing.sm)
      .background(Color.tidexSurfaceSecondary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))

      Text(.settingsPayEditorBreakOffsetFooter)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  /// "2 hours, 30 minutes" in the app's language, spelled out like the other steppers.
  private func formatOffset(_ minutes: Int) -> String {
    Duration.seconds(minutes * 60).formatted(
      .units(allowed: [.hours, .minutes], width: .wide).locale(.appLocale))
  }

  // MARK: - Deduction Input

  @ViewBuilder
  private var deductionInput: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayEditorBreakDeduction)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      inputLayout {
        Text(formatDeduction(deductionMinutes))
          .monospacedDigit()
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexTextPrimary)
          .frame(maxWidth: .infinity, alignment: .leading)

        Stepper(
          "", value: $deductionMinutes, in: PayLimits.breakMinutes.minutes,
          step: PayLimits.breakMinutes.minuteStep
        )
        .labelsHidden()
        .accessibilityLabel(Text(.settingsPayEditorBreakDeduction))
        .accessibilityValue(formatDeduction(deductionMinutes))
      }
      .padding(Spacing.sm)
      .background(Color.tidexSurfaceSecondary)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
    }
  }

  private func formatDeduction(_ minutes: Int) -> String {
    return String(localized: .settingsPayBreakMinutes(Int32(minutes)))
  }

  private var inputLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xs))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
  }

  private func methodTitle(for method: BreakMethod) -> String {
    switch method {
    case .proportional:
      return String(localized: .settingsPayBreakMethodProportional)

    case .baseOnly:
      return String(localized: .settingsPayBreakMethodBaseOnly)

    case .endOfShift:
      return String(localized: .settingsPayBreakMethodEndOfShift)

    case .fixedOffset:
      return String(localized: .settingsPayBreakMethodFixedOffset)

    case .none:
      return String(localized: .settingsPayBreakMethodNone)
    }
  }

  private var selectableBreakMethods: [BreakMethod] {
    BreakMethod.allCases.filter { $0 != .none }
  }

  private func normalizeMethodIfNeeded() {
    guard enabled, method == .none else { return }
    method = .proportional
  }
}

// MARK: - Break Method Row

private struct BreakMethodRow: View {
  let method: BreakMethod
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack {
        VStack(alignment: .leading, spacing: Spacing.micro) {
          Text(methodTitle)
            .font(isSelected ? .tidexLabelStrong : .tidexLabel)
            .foregroundStyle(Color.tidexTextPrimary)

          Text(methodDescription)
            .font(.tidexCaptionRegular)
            .foregroundStyle(Color.tidexTextSecondary)
            .fixedSize(horizontal: false, vertical: true)
        }

        Spacer()

        // Selection indicator
        ZStack {
          Circle()
            .stroke(isSelected ? Color.tidexBlueText : Color.tidexBorder, lineWidth: 1)
            .frame(width: 20, height: 20)

          if isSelected {
            Circle()
              .fill(Color.tidexBlueText)
              .frame(width: 10, height: 10)
          }
        }
      }
      .padding(Spacing.xs)
      .frame(minHeight: 44)
      .background(isSelected ? Color.tidexBrandPrimary.opacity(0.08) : Color.clear)
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.sm, style: .continuous))
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }

  private var methodTitle: String {
    switch method {
    case .proportional:
      return String(localized: .settingsPayBreakMethodProportional)

    case .baseOnly:
      return String(localized: .settingsPayBreakMethodBaseOnly)

    case .endOfShift:
      return String(localized: .settingsPayBreakMethodEndOfShift)

    case .fixedOffset:
      return String(localized: .settingsPayBreakMethodFixedOffset)

    case .none:
      return String(localized: .settingsPayBreakMethodNone)
    }
  }

  private var methodDescription: String {
    switch method {
    case .proportional:
      return String(localized: .settingsPayBreakMethodDescProportional)

    case .baseOnly:
      return String(localized: .settingsPayBreakMethodDescBaseOnly)

    case .endOfShift:
      return String(localized: .settingsPayBreakMethodDescEndOfShift)

    case .fixedOffset:
      return String(localized: .settingsPayBreakMethodDescFixedOffset)

    case .none:
      return String(localized: .settingsPayBreakMethodDescNone)
    }
  }
}

// MARK: - Preview

#Preview {
  ScrollView {
    BreakDeductionSection(
      enabled: .constant(true),
      method: .constant(.proportional),
      thresholdHours: .constant(5.5),
      deductionMinutes: .constant(30),
      offsetMinutes: .constant(120)
    )
    .padding()
  }
  .background(Color.tidexBackground)
}
