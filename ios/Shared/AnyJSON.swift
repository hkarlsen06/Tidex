import Foundation

/// Any JSON value, for payloads and diagnostics without a fixed shape.
enum AnyJSON: Codable, Hashable, Sendable {
  case null
  case bool(Bool)
  case integer(Int)
  case double(Double)
  case string(String)
  case object([String: AnyJSON])
  case array([AnyJSON])

  static let decoder = JSONDecoder()
  static let encoder = JSONEncoder()

  /// Encodes `value` and reads it back as JSON.
  init(_ value: some Encodable) throws {
    if let json = value as? AnyJSON {
      self = json
      return
    }
    self = try Self.decoder.decode(AnyJSON.self, from: Self.encoder.encode(value))
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    if container.decodeNil() {
      self = .null
    } else if let value = try? container.decode(Bool.self) {
      self = .bool(value)
    } else if let value = try? container.decode(Int.self) {
      self = .integer(value)
    } else if let value = try? container.decode(Double.self) {
      self = .double(value)
    } else if let value = try? container.decode(String.self) {
      self = .string(value)
    } else if let value = try? container.decode([AnyJSON].self) {
      self = .array(value)
    } else {
      self = .object(try container.decode([String: AnyJSON].self))
    }
  }

  func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .null: try container.encodeNil()
    case .bool(let value): try container.encode(value)
    case .integer(let value): try container.encode(value)
    case .double(let value): try container.encode(value)
    case .string(let value): try container.encode(value)
    case .object(let value): try container.encode(value)
    case .array(let value): try container.encode(value)
    }
  }

  var stringValue: String? {
    if case .string(let value) = self { return value }
    return nil
  }
}

extension AnyJSON: CustomStringConvertible {
  /// The value as JSON text.
  var description: String {
    guard let data = try? Self.encoder.encode(self) else { return "" }
    return String(decoding: data, as: UTF8.self)
  }
}

typealias JSONObject = [String: AnyJSON]

extension AnyJSON: ExpressibleByNilLiteral, ExpressibleByBooleanLiteral,
  ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral, ExpressibleByStringLiteral,
  ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral
{
  init(nilLiteral _: ()) { self = .null }
  init(booleanLiteral value: Bool) { self = .bool(value) }
  init(integerLiteral value: Int) { self = .integer(value) }
  init(floatLiteral value: Double) { self = .double(value) }
  init(stringLiteral value: String) { self = .string(value) }
  init(arrayLiteral elements: AnyJSON...) { self = .array(elements) }
  init(dictionaryLiteral elements: (String, AnyJSON)...) {
    self = .object(Dictionary(elements, uniquingKeysWith: { _, last in last }))
  }
}
