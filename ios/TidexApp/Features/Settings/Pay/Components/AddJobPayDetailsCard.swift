import SwiftUI

extension View {
  func addJobCardChrome() -> some View {
    padding(Spacing.md)
      .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.xxl))
  }
}

/// Payday picker with the common days in a grid and a row below for any other day.
struct AddJobPayDetailsCard: View {
  @Binding var payrollDay: Int
  @Binding var showingPaydayInput: Bool
  @Binding var paydayInputText: String
  var isPaydayInputFocused: FocusState<Bool>.Binding
  let onApplyPaydayInput: () -> Void

  private let payrollDayOptions = [1, 10, 15, 20, 25, 31]

  private var isCustomPayday: Bool {
    !payrollDayOptions.contains(payrollDay)
  }

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  private var columns: [GridItem] {
    let count = dynamicTypeSize.isAccessibilitySize ? 2 : 3
    return Array(repeating: GridItem(.flexible(), spacing: Spacing.xs), count: count)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(.settingsPayAddJobPayrollDay)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      LazyVGrid(columns: columns, spacing: Spacing.xs) {
        ForEach(payrollDayOptions, id: \.self) { day in
          AddJobPaydayButton(
            day: day,
            isLast: day == 31,
            isSelected: payrollDay == day && !showingPaydayInput,
            action: {
              showingPaydayInput = false
              payrollDay = day
            }
          )
        }
      }

      if showingPaydayInput {
        paydayTextField
      } else {
        otherPaydayButton
      }
    }
    .addJobCardChrome()
    .sensoryFeedback(.impact(weight: .light), trigger: showingPaydayInput) { _, new in new }
    .sensoryFeedback(.selection, trigger: payrollDay)
  }

  private var paydayTextField: some View {
    TextField(tidexPrompt: String(localized: .settingsPayAddJobPayrollDay), text: $paydayInputText)
      .accessibilityLabel(Text(.settingsPayAddJobPayrollDay))
      .font(.tidexButton)
      .foregroundStyle(Color.tidexBlueText)
      .keyboardType(.numberPad)
      .monospacedDigit()
      .multilineTextAlignment(.center)
      .focused(isPaydayInputFocused)
      .onAppear { isPaydayInputFocused.wrappedValue = true }
      .frame(maxWidth: .infinity, minHeight: 44)
      .background(Color.tidexSurfaceSecondary, in: .rect(cornerRadius: CornerRadius.field))
      .tidexFieldOutline(isFocused: isPaydayInputFocused.wrappedValue)
      .onChange(of: isPaydayInputFocused.wrappedValue) { _, focused in
        if !focused {
          onApplyPaydayInput()
        }
      }
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button(String(localized: .commonDone)) {
            onApplyPaydayInput()
          }
          .fontWeight(.semibold)
        }
      }
  }

  private var otherPaydayButton: some View {
    Button(action: {
      paydayInputText = isCustomPayday ? "\(payrollDay)" : ""
      showingPaydayInput = true
    }) {
      HStack(spacing: Spacing.xxs) {
        Image(systemName: "pencil")
          .font(.tidexCaptionRegular)
          .accessibilityHidden(true)
        if isCustomPayday {
          Text(.onboardingSettingsPaydayCustomValue(payrollDay))
        } else {
          Text(.onboardingSettingsPaydayOther)
        }
      }
      .font(isCustomPayday ? .tidexLabelStrong : .tidexLabel)
      .foregroundStyle(isCustomPayday ? Color.tidexTextOnBrand : Color.tidexTextSecondary)
      .frame(maxWidth: .infinity, minHeight: 44)
      .padding(.horizontal, Spacing.xs)
      .background(
        isCustomPayday
          ? Color.tidexBlue : Color.tidexSurfaceSecondary
      )
      .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityAddTraits(isCustomPayday ? .isSelected : [])
  }
}

private struct AddJobPaydayButton: View {
  let day: Int
  let isLast: Bool
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(dayText)
        .font(.tidexButton)
        .monospacedDigit()
        .foregroundStyle(isSelected ? Color.tidexTextOnBrand : Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
        .padding(.vertical, Spacing.xs)
        .padding(.horizontal, Spacing.xxs)
        .frame(maxWidth: .infinity, minHeight: 44)
        .background(isSelected ? Color.tidexBlue : Color.tidexSurfaceSecondary)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.md, style: .continuous))
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.settingsAccessibilityPaydayOption(dayText)))
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }

  private var dayText: String {
    isLast ? String(localized: .onboardingPersonalizePaydayLastDay) : "\(day)"
  }
}
