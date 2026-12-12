// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl type_contents_order
import SwiftUI

enum ShiftCardMetrics {
  static let verticalPadding: CGFloat = Spacing.md
  static let regularCardMinHeight: CGFloat = 89
}

/// Draw a fraction of the card so the progress animation never changes its layout.
struct ShiftCardProgress: Shape {
  var percentage: Double

  nonisolated var animatableData: Double {
    get { percentage }
    set { percentage = newValue }
  }

  func path(in rect: CGRect) -> Path {
    guard percentage.isFinite, percentage > 0, rect.width.isFinite, rect.width > 0 else {
      return Path()
    }
    var fill = rect
    fill.size.width *= CGFloat(min(percentage / 100, 1))
    return Path(fill)
  }
}

/// Shared two-row card layout used by feature-specific cards.
/// Each row is its own HStack so left/right items align per-row regardless of font size.
///
/// When `centerTrailing` is true, the trailing content floats vertically centered
/// against the full card height (use when there's no breakdown row).
struct ShiftCardContentLayout<
  LeadingTop: View, LeadingBottom: View, TrailingTop: View, TrailingBottom: View
>: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  private let rowSpacing: CGFloat
  private let centerTrailing: Bool
  private let leadingLayoutPriority: Double
  private let trailingLayoutPriority: Double
  private let trailingFixedHorizontal: Bool
  private let topRowAlignment: VerticalAlignment
  private let leadingTop: LeadingTop
  private let leadingBottom: LeadingBottom
  private let trailingTop: TrailingTop
  private let trailingBottom: TrailingBottom

  init(
    rowSpacing: CGFloat = Spacing.xxs,
    centerTrailing: Bool = false,
    leadingLayoutPriority: Double = 0,
    trailingLayoutPriority: Double = 1,
    trailingFixedHorizontal: Bool = true,
    topRowAlignment: VerticalAlignment = .lastTextBaseline,
    @ViewBuilder leadingTop: () -> LeadingTop,
    @ViewBuilder leadingBottom: () -> LeadingBottom,
    @ViewBuilder trailingTop: () -> TrailingTop,
    @ViewBuilder trailingBottom: () -> TrailingBottom
  ) {
    self.rowSpacing = rowSpacing
    self.centerTrailing = centerTrailing
    self.leadingLayoutPriority = leadingLayoutPriority
    self.trailingLayoutPriority = trailingLayoutPriority
    self.trailingFixedHorizontal = trailingFixedHorizontal
    self.topRowAlignment = topRowAlignment
    self.leadingTop = leadingTop()
    self.leadingBottom = leadingBottom()
    self.trailingTop = trailingTop()
    self.trailingBottom = trailingBottom()
  }

  var body: some View {
    Group {
      if dynamicTypeSize.isAccessibilitySize {
        stackedContent
      } else {
        ViewThatFits(in: .horizontal) {
          inlineContent
          stackedContent
        }
      }
    }
    .monospacedDigit()
  }

  private var stackedContent: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      VStack(alignment: .leading, spacing: rowSpacing) {
        leadingTop
        leadingBottom
      }
      .fixedSize(horizontal: false, vertical: true)

      VStack(alignment: .leading, spacing: rowSpacing) {
        trailingTop
          .lineLimit(trailingFixedHorizontal ? 1 : nil)
          .minimumScaleFactor(trailingFixedHorizontal ? 0.65 : 1)
        trailingBottom
      }
      .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder
  private var inlineContent: some View {
    if centerTrailing {
      // Column-based: trailing content floats centered vertically
      HStack(alignment: .center, spacing: 0) {
        VStack(alignment: .leading, spacing: rowSpacing) {
          leadingTop
          leadingBottom
        }
        .lineLimit(1)
        .layoutPriority(leadingLayoutPriority)

        Spacer(minLength: Spacing.sm)

        VStack(alignment: .trailing, spacing: rowSpacing) {
          trailingTop
          trailingBottom
        }
        .fixedSize(horizontal: trailingFixedHorizontal, vertical: false)
        .layoutPriority(trailingLayoutPriority)
      }
    } else {
      // Row-based: each row aligns left/right by baseline
      VStack(spacing: rowSpacing) {
        HStack(alignment: topRowAlignment, spacing: 0) {
          leadingTop
            .lineLimit(1)
            .layoutPriority(leadingLayoutPriority)
          Spacer(minLength: Spacing.sm)
          trailingTop
            .fixedSize(horizontal: trailingFixedHorizontal, vertical: false)
            .layoutPriority(trailingLayoutPriority)
        }
        HStack(alignment: .firstTextBaseline, spacing: 0) {
          leadingBottom
            .lineLimit(1)
            .layoutPriority(leadingLayoutPriority)
          Spacer(minLength: Spacing.sm)
          trailingBottom
            .fixedSize(horizontal: trailingFixedHorizontal, vertical: false)
            .layoutPriority(trailingLayoutPriority)
        }
      }
    }
  }
}
