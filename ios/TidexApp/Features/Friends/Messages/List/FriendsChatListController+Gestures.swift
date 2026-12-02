// Derived from exyte/Chat's UIList (MIT licence, Copyright (c) 2019 exyte).

import UIKit

extension FriendsChatListController: UIGestureRecognizerDelegate {
  func installGestures() {
    let tap = UITapGestureRecognizer(target: self, action: #selector(dismissKeyboard(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    tableView.addGestureRecognizer(tap)

    let longPress = UILongPressGestureRecognizer(target: self, action: #selector(openMenu(_:)))
    longPress.minimumPressDuration = FriendsThreadMessageMenuGesture.pressDuration
    // Once the menu opens, the row's own tap handlers must not also fire on release.
    longPress.cancelsTouchesInView = true
    longPress.delegate = self
    tableView.addGestureRecognizer(longPress)

    let pan = FriendsChatDirectionalPanGestureRecognizer(
      target: self, action: #selector(revealTimestamps(_:)))
    pan.targetKind = .timestampRevealGutter
    pan.direction = .left
    pan.cancelsTouchesInView = false
    pan.delaysTouchesBegan = false
    pan.delaysTouchesEnded = false
    pan.delegate = self
    tableView.addGestureRecognizer(pan)
  }

  // MARK: - Older messages

  func loadOlderMessages(_ olderMessages: FriendsChatOlderMessages) {
    // Set before the task starts, so the scrolls until then start no more loads.
    olderLoadInProgress = true
    Task {
      tableView.relayoutHeadersFooters()
      await olderMessages.load()
      // A load that changed the rows clears the flag after its table update. One that changed
      // nothing produces no update, so it clears the flag here and waits for the next drag.
      guard !updateInProgress, olderLoadInProgress else { return }
      olderLoadWaitsForDrag = true
      tableView.relayoutHeadersFooters { olderLoadInProgress = false }
      tableView.relayoutHeadersFooters()
    }
  }

  // MARK: - Keyboard

  @objc private func dismissKeyboard(_ recognizer: UITapGestureRecognizer) {
    guard recognizer.state == .ended else { return }
    UIApplication.shared.sendAction(
      #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
  }

  // MARK: - Menu

  @objc private func openMenu(_ recognizer: UILongPressGestureRecognizer) {
    guard recognizer.state == .began,
      let indexPath = menuRow(at: recognizer.location(in: tableView)),
      let id = item(at: indexPath)?.id,
      let cell = tableView.cellForRow(at: indexPath)
    else { return }
    let point = rowSpacePoint(recognizer.location(in: cell.contentView), in: cell.contentView)
    let focus = handle?.focus(rowID: id, at: point)
    presentMenu(rowID: id, cell: cell, attachmentID: focus?.attachmentID, focus: focus)
  }

  /// Opens the menu on a row on screen, from a double tap or a reaction tap in the row. Without
  /// the image's frame, the menu lifts the whole row but still reacts to the image.
  func openMenu(rowID: String, attachmentID: String?) {
    guard canOpenMenu(rowID), let indexPath = indexPath(of: rowID),
      let cell = tableView.cellForRow(at: indexPath)
    else { return }
    let focus = attachmentID.flatMap { handle?.focus(rowID: rowID, attachmentID: $0) }
    presentMenu(rowID: rowID, cell: cell, attachmentID: attachmentID, focus: focus)
  }

  private func presentMenu(
    rowID: String, cell: UITableViewCell, attachmentID: String?, focus: FriendsChatMenuFocus?
  ) {
    guard let window = tableView.window else { return }
    impactGenerator.impactOccurred()
    impactGenerator.prepare()
    let contentView = cell.contentView
    let rect = focus.map { rowSpaceRect($0.frameInRow, in: contentView) } ?? contentView.bounds
    let snapshot =
      contentView.resizableSnapshotView(
        from: rect, afterScreenUpdates: false, withCapInsets: .zero) ?? UIView()
    // The row is drawn upside down inside the upside-down table.
    snapshot.transform = CGAffineTransform(rotationAngle: .pi)
    onOpenMenu(
      FriendsChatMenuSource(
        rowID: rowID,
        attachmentID: attachmentID,
        snapshot: snapshot,
        frame: contentView.convert(rect, to: window),
        window: window,
        currentFrame: { [weak self] in self?.windowFrame(ofRow: rowID, focus: focus) }
      ))
  }

  private func menuRow(at location: CGPoint) -> IndexPath? {
    guard let indexPath = tableView.indexPathForRow(at: location),
      let item = item(at: indexPath), canOpenMenu(item.id)
    else { return nil }
    return indexPath
  }

  private func windowFrame(ofRow id: String, focus: FriendsChatMenuFocus?) -> CGRect? {
    guard let window = tableView.window, let indexPath = indexPath(of: id),
      let contentView = tableView.cellForRow(at: indexPath)?.contentView
    else { return nil }
    let current = focus.flatMap { handle?.focus(rowID: id, attachmentID: $0.attachmentID) }
    if focus != nil, current == nil { return nil }
    let rect = current.map { rowSpaceRect($0.frameInRow, in: contentView) } ?? contentView.bounds
    return contentView.convert(rect, to: window)
  }

  /// The row draws upside down in its cell, so its own space is the cell's turned half a turn.
  private func rowSpacePoint(_ point: CGPoint, in contentView: UIView) -> CGPoint {
    CGPoint(x: contentView.bounds.width - point.x, y: contentView.bounds.height - point.y)
  }

  private func rowSpaceRect(_ rect: CGRect, in contentView: UIView) -> CGRect {
    CGRect(
      x: contentView.bounds.width - rect.maxX, y: contentView.bounds.height - rect.maxY,
      width: rect.width, height: rect.height)
  }

  // MARK: - Timestamp reveal

  /// A swipe left where no row is, for example between two days. Rows have their own surfaces
  /// for the same gesture.
  @objc private func revealTimestamps(_ recognizer: UIPanGestureRecognizer) {
    let value = dragValue(recognizer)
    switch recognizer.state {
    case .began:
      timestampRevealPassedMinimumDistance = false
      timestampRevealChanged(value)
    case .changed:
      timestampRevealChanged(value)
    case .ended:
      timestampRevealChanged(value)
      timestampRevealFinished(value)
    case .possible:
      break
    default:
      timestampRevealFinished(value)
    }
  }

  private func dragValue(_ recognizer: UIPanGestureRecognizer) -> FriendsChatReplyDragValue {
    let space = tableView.window ?? tableView
    let translation = recognizer.translation(in: space)
    let velocity = recognizer.velocity(in: space)
    let location = recognizer.location(in: space)
    return FriendsChatReplyDragValue(
      location: location,
      startLocation: CGPoint(x: location.x - translation.x, y: location.y - translation.y),
      translation: CGSize(width: translation.x, height: translation.y),
      velocity: CGSize(width: velocity.x, height: velocity.y)
    )
  }

  private func timestampRevealChanged(_ value: FriendsChatReplyDragValue) {
    if !timestampRevealPassedMinimumDistance {
      guard
        FriendsChatPanGestureResolver.hasPassedMinimumDistance(
          translation: value.translation,
          minimumDistance: FriendsChatTimestampRevealResolver.minimumDistance
        )
      else { return }
      timestampRevealPassedMinimumDistance = true
    }
    onTimestampRevealChanged(value)
  }

  private func timestampRevealFinished(_ value: FriendsChatReplyDragValue) {
    if timestampRevealPassedMinimumDistance { onTimestampRevealEnded(value) }
    timestampRevealPassedMinimumDistance = false
  }

  private func timestampRevealShouldBegin(_ recognizer: UIPanGestureRecognizer) -> Bool {
    let location = recognizer.location(in: tableView)
    guard !sections.isEmpty, tableView.bounds.contains(location),
      tableView.indexPathForRow(at: location) == nil
    else {
      return false
    }
    let velocity = recognizer.velocity(in: tableView.window ?? tableView)
    return FriendsChatPanGestureResolver.hasDirectionalHorizontalIntent(
      velocity: CGSize(width: velocity.x, height: velocity.y),
      direction: .left
    )
  }

  // MARK: - Delegate

  func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
    switch recognizer {
    case is UILongPressGestureRecognizer: menuRow(at: recognizer.location(in: tableView)) != nil
    case let pan as FriendsChatDirectionalPanGestureRecognizer: timestampRevealShouldBegin(pan)
    default: true
    }
  }

  func gestureRecognizer(
    _: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
