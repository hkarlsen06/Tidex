import SwiftUI

struct CalendarPickerOption<Value: Hashable> {
  let value: Value
  let title: LocalizedStringResource
}

/// Uses the native segmented picker when its titles fit, or full-width choices otherwise.
struct AdaptiveCalendarPicker<Value: Hashable>: View {
  @Binding var selection: Value
  let options: [CalendarPickerOption<Value>]

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  init(selection: Binding<Value>, options: [CalendarPickerOption<Value>]) {
    self._selection = selection
    self.options = options
    _ = CalendarPickerAppearance.apply
  }

  var body: some View {
    ViewThatFits(in: .horizontal) {
      if !dynamicTypeSize.isAccessibilitySize {
        Picker(selection: animatedSelection) {
          ForEach(options, id: \.value) { option in
            Text(option.title).tag(option.value)
          }
        } label: {
          EmptyView()
        }
        .pickerStyle(.segmented)
        .controlSize(.large)
      }

      VStack(spacing: Spacing.xxs) {
        ForEach(options, id: \.value) { option in
          stackedOption(option)
        }
      }
      .padding(Spacing.xxs)
      .background(
        RoundedRectangle(cornerRadius: CornerRadius.xxl).fill(Color.tidexSurfaceSecondary))
    }
  }

  private var animatedSelection: Binding<Value> {
    $selection.animation(MotionTokens.optionalAnimation(.feedback, reduceMotion: reduceMotion))
  }

  private func stackedOption(_ option: CalendarPickerOption<Value>) -> some View {
    let isSelected = selection == option.value
    return Button {
      animatedSelection.wrappedValue = option.value
    } label: {
      Text(option.title)
        .font(.tidexSubheadline.weight(.semibold))
        .foregroundStyle(isSelected ? Color.tidexTextPrimary : Color.tidexTextMuted)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Spacing.sm)
        .padding(.vertical, Spacing.xs)
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
        .background(
          RoundedRectangle(cornerRadius: CornerRadius.lg)
            .fill(isSelected ? Color.tidexSurfacePrimary : .clear))
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
}

@MainActor
private enum CalendarPickerAppearance {
  static let apply: Void = {
    let control = UISegmentedControl.appearance()
    control.backgroundColor = UIColor(resource: .tidexSurfaceSecondary)
    control.selectedSegmentTintColor = UIColor(Color.tidexSurfacePrimary)
    let font = UIFont.systemFont(
      ofSize: UIFont.preferredFont(forTextStyle: .subheadline).pointSize, weight: .semibold)
    control.setTitleTextAttributes(
      [.foregroundColor: UIColor(resource: .tidexTextMuted), .font: font], for: .normal)
    control.setTitleTextAttributes(
      [.foregroundColor: UIColor(resource: .tidexTextPrimary), .font: font], for: .selected)
  }()
}
