// Derived from exyte/Chat's UIList (MIT licence, Copyright (c) 2019 exyte).

import SwiftUI
import UIKit

/// Owns the chat list's table: applies SwiftUI's updates, keeps the reading position, scrolls,
/// loads older pages and hands the held row to the menu.
@MainActor
final class FriendsChatListController: NSObject {
  let tableView = FriendsChatTableView(frame: .zero, style: .grouped)
  weak var handle: FriendsChatListHandle?

  var rowConfiguration: (String) -> any UIContentConfiguration = { _ in
    UIListContentConfiguration.cell()
  }
  var olderMessages: FriendsChatOlderMessages?
  var canOpenMenu: (String) -> Bool = { _ in false }
  var onOpenMenu: (FriendsChatMenuSource) -> Void = { _ in }
  var onDistanceFromNewestChange: (CGFloat) -> Void = { _ in }
  var onScrollRequestFinished: (FriendsChatScrollRequest) -> Void = { _ in }
  var onVisibleRowsChanged: ([String]) -> Void = { _ in }
  var onPulledPastNewest: () -> Void = {}
  var onTimestampRevealChanged: (FriendsChatReplyDragValue) -> Void = { _ in }
  var onTimestampRevealEnded: (FriendsChatReplyDragValue) -> Void = { _ in }

  /// What the table shows. SwiftUI's latest sections wait in `latestSections` for the next apply.
  private(set) var sections: [FriendsChatListSection] = []
  private var latestSections: [FriendsChatListSection] = []
  private var latestRequest: FriendsChatScrollRequest?
  private var appliedRequestID: UUID?
  private var latestBottomInset: CGFloat = 0
  private var isApplyScheduled = false
  /// An animated scroll to a row, until it settles.
  private var rowScrollInFlight: (request: FriendsChatScrollRequest, rowID: String)?
  private var lastVisibleRows: [String] = []
  /// Set while SwiftUI's update runs. A scroll it causes reports on the next turn, because the
  /// reports change SwiftUI state.
  private var isInViewUpdate = false

  /// Set from SwiftUI's update until the table has applied it, so a scroll meanwhile loads no page.
  var updateInProgress = false
  /// Bumped by every explicit scroll, so a deferred bottom anchor from an earlier reload can't undo it.
  private var bottomAnchorGeneration = 0
  var olderLoadInProgress = false
  /// A load that changed nothing waits for the next drag. Otherwise the relayout after it calls
  /// `scrollViewDidScroll`, which loads again, forever.
  var olderLoadWaitsForDrag = false
  /// Whether the current drag started at the newest row, and whether it already pulled past it.
  private var dragStartedAtNewest: Bool?
  private var didReportPullInDrag = false

  let impactGenerator = UIImpactFeedbackGenerator(style: .heavy)
  var timestampRevealPassedMinimumDistance = false

  private static let rowReuseID = "Row"
  private static let dayReuseID = "Day"
  private static let pinnedThreshold: CGFloat = 1
  private static let newestEdgeTolerance: CGFloat = 8
  /// How far past the newest row a drag pulls before the composer takes focus.
  nonisolated static let pullToFocusDistance: CGFloat = 24

  override init() {
    super.init()
    tableView.transform = CGAffineTransform(rotationAngle: .pi)
    tableView.dataSource = self
    tableView.delegate = self
    tableView.register(UITableViewCell.self, forCellReuseIdentifier: Self.rowReuseID)
    tableView.register(
      UITableViewHeaderFooterView.self, forHeaderFooterViewReuseIdentifier: Self.dayReuseID)
    // The chat's own background shows through.
    tableView.backgroundColor = .clear
    tableView.separatorStyle = .none
    tableView.showsVerticalScrollIndicator = false
    tableView.scrollsToTop = false
    // A short chat still bounces, so pulling past the newest row can focus the composer.
    tableView.alwaysBounceVertical = true
    tableView.keyboardDismissMode = .interactive
    tableView.sectionHeaderTopPadding = 0
    tableView.estimatedSectionHeaderHeight = 0
    tableView.tableFooterView = UIView(frame: .zero)
    tableView.onFirstLayout = { [weak self] in self?.scheduleApply() }
    installGestures()
  }

  // MARK: - Updates

  /// Takes SwiftUI's latest state. The rows change on the next main-queue turn, once for
  /// however many updates arrive before it, so a reload never runs inside SwiftUI's update.
  /// The inset changes at once, so the newest row never slips behind the composer for a frame.
  func update(
    sections: [FriendsChatListSection], scrollRequest: FriendsChatScrollRequest?,
    bottomInset: CGFloat
  ) {
    isInViewUpdate = true
    defer { isInViewUpdate = false }
    if let scrollRequest, scrollRequest.id != latestRequest?.id { bottomAnchorGeneration += 1 }
    latestSections = sections
    latestRequest = scrollRequest
    latestBottomInset = bottomInset
    if tableView.hasLaidOutInWindow { applyBottomInset() }
    let changesTable = sections != self.sections || hasPendingRequest
    if changesTable {
      updateInProgress = true
      scheduleApply()
    }
  }

  private var hasPendingRequest: Bool {
    latestRequest.map { $0.id != appliedRequestID } ?? false
  }

  private func scheduleApply() {
    guard !isApplyScheduled else { return }
    isApplyScheduled = true
    DispatchQueue.main.async { [weak self] in self?.apply() }
  }

  private func apply() {
    isApplyScheduled = false
    // The opening scroll needs real bounds. `onFirstLayout` schedules this again.
    guard tableView.hasLaidOutInWindow else { return }
    applyBottomInset()
    let request = hasPendingRequest ? latestRequest : nil
    let changesSections = latestSections != sections
    guard changesSections || request != nil else {
      updateInProgress = false
      return
    }
    if changesSections {
      reload()
      // A reload stops an animated scroll partway, so it lands at once instead.
      if request == nil { landRowScrollInFlight() }
    }
    if let request {
      appliedRequestID = request.id
      perform(request)
    }
    tableView.relayoutHeadersFooters {
      updateInProgress = false
      olderLoadInProgress = false
      olderLoadWaitsForDrag = false
    }
    tableView.relayoutHeadersFooters()
    reportVisibleRows()
  }

  private func applyBottomInset() {
    guard tableView.contentInset.top != latestBottomInset else { return }
    let wasPinned = isPinnedToNewest
    tableView.contentInset.top = latestBottomInset
    guard wasPinned else { return }
    if hasRows {
      maintainBottomAnchorIfNeeded(wasPinnedToBottom: true)
    } else {
      tableView.setContentOffset(
        CGPoint(x: tableView.contentOffset.x, y: -tableView.adjustedContentInset.top),
        animated: false)
    }
  }

  private func reload() {
    let wasPinned = isPinnedToNewest
    // Scrolled up in history: keep the visible row where it is when rows arrive at either end.
    // An explicit scroll follows a pending request, and an empty table has nothing to anchor to.
    if !wasPinned, !hasPendingRequest, !sections.isEmpty {
      reloadPreservingVisibleAnchor()
      return
    }
    sections = latestSections
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    UIView.performWithoutAnimation {
      tableView.reloadData()
      tableView.layoutIfNeeded()
    }
    maintainBottomAnchorIfNeeded(wasPinnedToBottom: wasPinned)
    CATransaction.commit()
  }

  /// Reloads and moves the offset so the first visible row keeps its place on screen.
  private func reloadPreservingVisibleAnchor() {
    var anchor: (id: String, screenY: CGFloat)?
    if let first = tableView.indexPathsForVisibleRows?.first, let item = item(at: first) {
      anchor = (item.id, tableView.rectForRow(at: first).minY - tableView.contentOffset.y)
    }
    sections = latestSections

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    UIView.performWithoutAnimation {
      tableView.reloadData()
      tableView.layoutIfNeeded()
    }
    if let anchor, let indexPath = indexPath(of: anchor.id) {
      let offset = tableView.rectForRow(at: indexPath).minY - anchor.screenY
      // Setting the offset ends a fling, so it is left alone when the rows before the anchor
      // kept their height, as they do when older messages arrive.
      if abs(offset - tableView.contentOffset.y) > 0.5 {
        tableView.setContentOffset(CGPoint(x: 0, y: offset), animated: false)
      }
    }
    tableView.relayoutHeadersFooters()
  }

  // MARK: - Scrolling

  /// The newest row rests above the composer, at minus the table's top inset.
  private var distanceFromNewest: CGFloat {
    tableView.contentOffset.y + tableView.adjustedContentInset.top
  }

  private var isPinnedToNewest: Bool {
    distanceFromNewest <= Self.pinnedThreshold
  }

  private var canAdjustBottomAnchor: Bool {
    !tableView.isDragging && !tableView.isTracking && !tableView.isDecelerating
  }

  private var hasRows: Bool {
    tableView.numberOfSections > 0 && tableView.numberOfRows(inSection: 0) > 0
  }

  /// Keeps the newest row in view after a reload, and once more on the next turn, when self-sizing
  /// rows have settled. A scroll request that arrives meanwhile wins.
  func maintainBottomAnchorIfNeeded(wasPinnedToBottom: Bool) {
    guard wasPinnedToBottom, !hasPendingRequest, rowScrollInFlight == nil, canAdjustBottomAnchor
    else { return }
    let generation = bottomAnchorGeneration
    scrollToNewest()
    DispatchQueue.main.async { [weak self] in
      guard let self, bottomAnchorGeneration == generation, !hasPendingRequest,
        canAdjustBottomAnchor
      else { return }
      scrollToNewest()
    }
  }

  private func perform(_ request: FriendsChatScrollRequest) {
    bottomAnchorGeneration += 1
    if let inFlight = rowScrollInFlight {
      rowScrollInFlight = nil
      onScrollRequestFinished(inFlight.request)
    }
    switch request.target {
    case .newest:
      scrollToNewest()
      onScrollRequestFinished(request)
    case .row(let id, let animated):
      scrollToRow(id, request: request, animated: animated)
    }
  }

  private func scrollToNewest() {
    guard hasRows else { return }
    tableView.layoutIfNeeded()
    tableView.scrollToRow(at: IndexPath(row: 0, section: 0), at: .top, animated: false)
  }

  /// Centers the row. Rows near it may change height once they are drawn, so it centers again
  /// when the scroll settles: on the next turn, or at the end of the animation.
  private func scrollToRow(_ id: String, request: FriendsChatScrollRequest, animated: Bool) {
    tableView.layoutIfNeeded()
    guard let offset = centeredOffset(ofRow: id) else {
      onScrollRequestFinished(request)
      return
    }
    guard animated, abs(offset - tableView.contentOffset.y) > 1 else {
      tableView.setContentOffset(CGPoint(x: 0, y: offset), animated: false)
      let generation = bottomAnchorGeneration
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        if bottomAnchorGeneration == generation, canAdjustBottomAnchor,
          let offset = centeredOffset(ofRow: id)
        {
          tableView.setContentOffset(CGPoint(x: 0, y: offset), animated: false)
        }
        onScrollRequestFinished(request)
      }
      return
    }
    rowScrollInFlight = (request, id)
    tableView.setContentOffset(CGPoint(x: 0, y: offset), animated: true)
  }

  /// Ends the animated scroll at the row's centre, as it is now, and reports it finished.
  private func landRowScrollInFlight() {
    guard let inFlight = rowScrollInFlight else { return }
    rowScrollInFlight = nil
    bottomAnchorGeneration += 1
    if let offset = centeredOffset(ofRow: inFlight.rowID) {
      tableView.setContentOffset(CGPoint(x: 0, y: offset), animated: false)
    }
    onScrollRequestFinished(inFlight.request)
  }

  /// The offset that centers the row in the part of the list the composer leaves free, within the
  /// scrollable range.
  private func centeredOffset(ofRow id: String) -> CGFloat? {
    guard let indexPath = indexPath(of: id) else { return nil }
    let inset = tableView.adjustedContentInset
    let lowest = -inset.top
    let highest = max(lowest, tableView.contentSize.height - tableView.bounds.height + inset.bottom)
    let freeHeight = tableView.bounds.height - inset.top - inset.bottom
    let target = tableView.rectForRow(at: indexPath).midY - inset.top - freeHeight / 2
    return max(lowest, min(target, highest))
  }

  // MARK: - Reporting

  /// The rows on screen and not under the composer, newest first. The composer covers the
  /// flipped table's top inset.
  private func reportVisibleRows() {
    let visibleTop = tableView.contentOffset.y + tableView.adjustedContentInset.top
    let visibleBottom = tableView.contentOffset.y + tableView.bounds.height
    let rows = (tableView.indexPathsForVisibleRows ?? []).sorted().compactMap { indexPath in
      let rect = tableView.rectForRow(at: indexPath)
      return rect.maxY > visibleTop && rect.minY < visibleBottom ? item(at: indexPath)?.id : nil
    }
    guard rows != lastVisibleRows else { return }
    lastVisibleRows = rows
    onVisibleRowsChanged(rows)
  }

  /// Only a drag that starts at the newest row counts, so a fast scroll that overshoots it
  /// doesn't open the keyboard.
  private func reportPullPastNewestIfNeeded() {
    guard tableView.isTracking else { return }
    let offset = tableView.contentOffset.y
    let newestEdge = -tableView.adjustedContentInset.top
    if dragStartedAtNewest == nil {
      dragStartedAtNewest = offset <= newestEdge + Self.newestEdgeTolerance
    }
    guard dragStartedAtNewest == true, !didReportPullInDrag,
      offset < newestEdge - Self.pullToFocusDistance
    else { return }
    didReportPullInDrag = true
    onPulledPastNewest()
  }

  // MARK: - Rows

  func item(at indexPath: IndexPath) -> FriendsChatListItem? {
    guard sections.indices.contains(indexPath.section) else { return nil }
    let items = sections[indexPath.section].items
    return items.indices.contains(indexPath.row) ? items[indexPath.row] : nil
  }

  func indexPath(of id: String) -> IndexPath? {
    for (section, day) in sections.enumerated() {
      if let row = day.items.firstIndex(where: { $0.id == id }) {
        return IndexPath(row: row, section: section)
      }
    }
    return nil
  }
}

extension FriendsChatListController: UITableViewDataSource, UITableViewDelegate {
  func numberOfSections(in _: UITableView) -> Int {
    sections.count
  }

  func tableView(_: UITableView, numberOfRowsInSection section: Int) -> Int {
    sections[section].items.count
  }

  func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
    let cell = tableView.dequeueReusableCell(withIdentifier: Self.rowReuseID, for: indexPath)
    cell.selectionStyle = .none
    cell.backgroundConfiguration = .clear()
    cell.contentConfiguration = rowConfiguration(
      sections[indexPath.section].items[indexPath.row].id)
    cell.contentView.backgroundColor = .clear
    return cell
  }

  // Zero would mean the grouped style's default gap.
  func tableView(_: UITableView, heightForHeaderInSection _: Int) -> CGFloat {
    .leastNormalMagnitude
  }

  func tableView(_: UITableView, heightForFooterInSection _: Int) -> CGFloat {
    UITableView.automaticDimension
  }

  /// The day, above its rows on screen: a footer, because the table is upside down.
  func tableView(_ tableView: UITableView, viewForFooterInSection section: Int) -> UIView? {
    let view = tableView.dequeueReusableHeaderFooterView(withIdentifier: Self.dayReuseID)
    let day = sections[section].day
    view?.contentConfiguration = UIHostingConfiguration {
      FriendsThreadDateSeparator(date: day).rotationEffect(.degrees(180))
    }
    .minSize(width: 0, height: 0)
    .margins(.all, 0)
    view?.backgroundConfiguration = .clear()
    return view
  }

  func scrollViewWillBeginDragging(_: UIScrollView) {
    olderLoadWaitsForDrag = false
    dragStartedAtNewest = nil
    didReportPullInDrag = false
    // The person took over from an animated scroll.
    if let inFlight = rowScrollInFlight {
      rowScrollInFlight = nil
      onScrollRequestFinished(inFlight.request)
    }
  }

  func scrollViewDidEndScrollingAnimation(_: UIScrollView) {
    landRowScrollInFlight()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    guard !isInViewUpdate else {
      DispatchQueue.main.async { [weak self] in self?.scrollViewDidScroll(scrollView) }
      return
    }
    let offset = scrollView.contentOffset.y
    onDistanceFromNewestChange(distanceFromNewest)
    reportPullPastNewestIfNeeded()
    reportVisibleRows()
    guard !sections.isEmpty, !updateInProgress, !olderLoadInProgress, !olderLoadWaitsForDrag,
      let olderMessages, olderMessages.hasMore,
      offset >= scrollView.contentSize.height - scrollView.bounds.height - 1
        - olderMessages.triggerDistance
    else { return }
    loadOlderMessages(olderMessages)
  }
}
