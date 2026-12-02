import UIKit
import XCTest

@testable import Tidex

/// The chat list's table behaviours the ExyteChat fork fixed, on a real table with 44-point rows
/// in a 200-point window. The table is upside down: offset 0 shows the newest row.
@MainActor
final class FriendsChatListTests: XCTestCase {
  func testAnExplicitScrollSurvivesADeferredBottomAnchor() async throws {
    let list = try await ListFixture(rowCount: 40)

    list.controller.maintainBottomAnchorIfNeeded(wasPinnedToBottom: true)
    list.update(scrollRequest: FriendsChatScrollRequest(target: .row("row-35", animated: false)))
    await nextMainTurn()
    let historyOffset = list.table.contentOffset.y
    XCTAssertGreaterThan(historyOffset, 1_000)

    await nextMainTurn()
    XCTAssertEqual(list.table.contentOffset.y, historyOffset, accuracy: 1)
  }

  func testAPendingScrollSuppressesTheBottomAnchor() async throws {
    let list = try await ListFixture(rowCount: 40)
    list.table.setContentOffset(CGPoint(x: 0, y: 400), animated: false)
    list.update(scrollRequest: FriendsChatScrollRequest(target: .row("row-35", animated: false)))

    list.controller.maintainBottomAnchorIfNeeded(wasPinnedToBottom: true)

    XCTAssertEqual(list.table.contentOffset.y, 400)
  }

  func testAScrollToAMissingRowMovesNothingAndStillFinishes() async throws {
    let list = try await ListFixture(rowCount: 40)
    var finished: [UUID] = []
    list.controller.onScrollRequestFinished = { finished.append($0.id) }
    list.controller.maintainBottomAnchorIfNeeded(wasPinnedToBottom: true)
    list.table.setContentOffset(CGPoint(x: 0, y: 400), animated: false)

    let request = FriendsChatScrollRequest(target: .row("missing", animated: true))
    list.update(scrollRequest: request)
    await nextMainTurn()

    XCTAssertEqual(list.table.contentOffset.y, 400)
    XCTAssertEqual(finished, [request.id])
  }

  func testRowsArrivingAtBothEndsKeepTheReadRowInPlace() async throws {
    let list = try await ListFixture(rowCount: 40)
    list.table.setContentOffset(CGPoint(x: 0, y: 400), animated: false)
    let anchor = try XCTUnwrap(list.table.indexPathsForVisibleRows?.first)
    let anchorID = list.ids[anchor.row]
    let screenY = list.table.rectForRow(at: anchor).minY - list.table.contentOffset.y

    list.update(ids: ["newest"] + list.ids + (0..<20).map { "older-\($0)" })
    await nextMainTurn()

    let moved = try XCTUnwrap(list.controller.indexPath(of: anchorID))
    XCTAssertEqual(moved.row, anchor.row + 1)
    XCTAssertEqual(
      list.table.rectForRow(at: moved).minY - list.table.contentOffset.y, screenY, accuracy: 0.5)
  }

  func testALoadThatChangesNothingWaitsForTheNextDrag() async throws {
    let list = try await ListFixture(rowCount: 3)
    var loads = 0
    list.controller.olderMessages = FriendsChatOlderMessages(hasMore: true, triggerDistance: 100) {
      loads += 1
    }

    list.controller.scrollViewDidScroll(list.table)
    await settle()
    XCTAssertEqual(loads, 1)

    list.controller.scrollViewDidScroll(list.table)
    await settle()
    XCTAssertEqual(loads, 1)

    list.controller.scrollViewWillBeginDragging(list.table)
    list.controller.scrollViewDidScroll(list.table)
    await settle()
    XCTAssertEqual(loads, 2)
  }

  func testUpdatesBeforeTheTableChangesApplyOnceWithTheLatestRows() async throws {
    let list = try await ListFixture(rowCount: 3)

    list.update(ids: ["between"] + list.ids)
    list.update(ids: ["latest"] + list.ids.dropFirst())
    XCTAssertEqual(list.table.numberOfRows(inSection: 0), 3)

    await nextMainTurn()
    XCTAssertEqual(list.table.numberOfRows(inSection: 0), 4)
    XCTAssertTrue(list.built.contains("latest"))
    XCTAssertFalse(list.built.contains("between"))
  }

  /// A row behind the composer has not been seen, so it must not count toward a read receipt.
  func testARowBehindTheComposerIsNotReportedVisible() async throws {
    let list = try await ListFixture(rowCount: 40, bottomInset: 100)
    var newestVisible: String?
    list.controller.onVisibleRowsChanged = { newestVisible = $0.first }

    list.table.setContentOffset(CGPoint(x: 0, y: -50), animated: false)

    XCTAssertEqual(newestVisible, "row-1")
  }
}

@MainActor
private final class ListFixture {
  let controller = FriendsChatListController()
  private(set) var ids: [String]
  /// Every row id the table asked a cell for.
  private(set) var built: [String] = []
  private let window: UIWindow
  private let bottomInset: CGFloat

  var table: UITableView { controller.tableView }

  init(rowCount: Int, bottomInset: CGFloat = 0) async throws {
    let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    window = UIWindow(windowScene: scene)
    window.frame = CGRect(x: 0, y: 0, width: 320, height: 200)
    ids = (0..<rowCount).map { "row-\($0)" }
    self.bottomInset = bottomInset
    controller.rowConfiguration = { [unowned self] id in
      built.append(id)
      var configuration = UIListContentConfiguration.cell()
      configuration.text = id
      return configuration
    }
    table.rowHeight = 44
    table.estimatedRowHeight = 44
    table.contentInsetAdjustmentBehavior = .never
    table.frame = window.bounds
    window.addSubview(table)
    update()
    table.layoutIfNeeded()
    await nextMainTurn()
  }

  func update(ids: [String]? = nil, scrollRequest: FriendsChatScrollRequest? = nil) {
    if let ids { self.ids = ids }
    let items = self.ids.map { FriendsChatListItem(id: $0, version: 0) }
    controller.update(
      sections: [FriendsChatListSection(day: Date(timeIntervalSince1970: 0), items: items)],
      scrollRequest: scrollRequest,
      bottomInset: bottomInset
    )
  }
}

@MainActor
private func nextMainTurn() async {
  await withCheckedContinuation { continuation in
    DispatchQueue.main.async { continuation.resume() }
  }
}

/// Lets a started page load run to its end.
@MainActor
private func settle() async {
  for _ in 0..<5 { await nextMainTurn() }
}
