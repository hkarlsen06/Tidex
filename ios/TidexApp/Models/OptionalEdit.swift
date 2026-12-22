/// A change to a field that can be empty, so clearing it differs from leaving it alone.
enum OptionalEdit<Value: Equatable & Sendable>: Equatable, Sendable {
  case unchanged
  case changed(Value?)

  var isChanged: Bool { self != .unchanged }

  /// The value after the edit, for a field that held `current`.
  func applied(to current: Value?) -> Value? {
    if case .changed(let value) = self { return value }
    return current
  }
}
