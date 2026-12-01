import Foundation

/// One row of the pay history: a saved wage entry or a payday change.
enum PayHistoryItem: Identifiable {
  case wage(WageTimelineEntry)
  case payday(PaydayTimeline.Change, type: WageTimelineEntry.EntryType)

  var id: String {
    switch self {
    case .wage(let entry): entry.id
    case .payday(let change, _): "payday-\(change.effectiveFromWindowStart)"
    }
  }

  /// The first work day it covers. Starting pay has none.
  private var startDate: String? {
    switch self {
    case .wage(let entry): entry.snapshot.from_date
    case .payday(let change, _): change.effectiveFromWindowStart
    }
  }

  /// Newest first, with starting pay last. A wage entry comes before a payday change that
  /// starts the same day.
  static func merged(
    wage entries: [WageTimelineEntry], payday changes: [PaydayTimeline.Change], today: String
  ) -> [PayHistoryItem] {
    let current = changes.last { $0.effectiveFromWindowStart <= today }
    let paydayItems = changes.map { change in
      let type: WageTimelineEntry.EntryType =
        change.effectiveFromWindowStart > today ? .future : change == current ? .current : .past
      return PayHistoryItem.payday(change, type: type)
    }
    return (entries.map(PayHistoryItem.wage) + paydayItems).sorted { lhs, rhs in
      let left = lhs.startDate ?? ""
      let right = rhs.startDate ?? ""
      if left != right { return left > right }
      return lhs.isWage && !rhs.isWage
    }
  }

  private var isWage: Bool {
    if case .wage = self { return true }
    return false
  }
}
