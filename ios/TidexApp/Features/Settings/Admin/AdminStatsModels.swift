import Foundation

/// The Stats page from `adminStats:overview`. The server picks the sections, their wording and what
/// each item is, and the app draws each item by its kind.
struct AdminStats: Decodable, Sendable {
  /// The spans the page can count. Every section that follows the picked one says so.
  enum Period: Int, CaseIterable, Identifiable, Sendable {
    case week = 7
    case month = 30
    case twelveWeeks = 84

    var id: Int { rawValue }
    var title: String { self == .twelveWeeks ? "12 weeks" : "\(rawValue) days" }
  }

  let sections: [Section]

  struct Section: Decodable, Identifiable, Sendable {
    let title: String
    /// Who and when everything in the section counts.
    let base: String
    let items: [Item]

    var id: String { title }
  }

  enum Item: Decodable, Sendable {
    case metrics([Metric])
    case alerts([Alert])
    case bars(title: String?, [Bar])
    case columns(title: String, note: String?, [Column])
    case answers([Answer])
    /// A kind this build doesn't know, from a newer server.
    case unknown

    private enum CodingKeys: String, CodingKey {
      case kind, title, note, metrics, alerts, bars, columns, answers
    }

    init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)
      let title = try container.decodeIfPresent(String.self, forKey: .title)
      switch try container.decode(String.self, forKey: .kind) {
      case "metrics":
        self = .metrics(try container.decode([Metric].self, forKey: .metrics))

      case "alerts":
        self = .alerts(try container.decode([Alert].self, forKey: .alerts))

      case "bars":
        self = .bars(title: title, try container.decode([Bar].self, forKey: .bars))

      case "columns":
        self = .columns(
          title: title ?? "", note: try container.decodeIfPresent(String.self, forKey: .note),
          try container.decode([Column].self, forKey: .columns))

      case "answers":
        self = .answers(try container.decode([Answer].self, forKey: .answers))

      default:
        self = .unknown
      }
    }
  }

  // Each `key` opens the stat behind the number, from `adminStats:detail`.

  struct Metric: Decodable, Identifiable, Sendable {
    let key: String
    let label: String
    let value: String
    let change: Change?
    /// The same number over the period, oldest first.
    let trend: [Int]?

    var id: String { key }
  }

  /// How a number compares with the period before, such as "from 72".
  struct Change: Decodable, Sendable {
    enum Direction: String, Decodable, Sendable {
      case up, down, flat
    }

    let text: String
    let direction: Direction
  }

  struct Alert: Decodable, Identifiable, Sendable {
    let key: String
    let title: String
    let detail: String
    let value: String

    var id: String { key }
  }

  struct Bar: Decodable, Identifiable, Sendable {
    let key: String?
    let label: String
    let text: String
    /// From 0 to 1.
    let share: Double

    var id: String { label }
  }

  struct Column: Decodable, Identifiable, Sendable {
    let key: String?
    let label: String
    let value: Int
    let text: String

    var id: String { label }
  }

  /// A question with its most common answer.
  struct Answer: Decodable, Identifiable, Sendable {
    let key: String
    let label: String
    let value: String
    let share: String?

    var id: String { key }
  }
}

/// What one number counts and who is in it, from `adminStats:detail`.
struct AdminStatDetail: Decodable, Sendable {
  let title: String
  let value: String
  /// Who and when the number counts.
  let base: String
  let explanation: String?
  let chart: Chart?
  let bars: [BarGroup]
  var people: [PeopleGroup]

  struct Chart: Decodable, Sendable {
    let title: String
    let points: [Point]
  }

  struct Point: Decodable, Identifiable, Sendable {
    let label: String
    let value: Int

    var id: String { label }
  }

  struct BarGroup: Decodable, Identifiable, Sendable {
    let title: String
    let bars: [AdminStats.Bar]

    var id: String { title }
  }

  struct PeopleGroup: Decodable, Identifiable, Sendable {
    let title: String
    /// Everyone in the group. `people` stops at 500.
    let total: Int
    var people: [Person]

    var id: String { title }
  }

  struct Person: Decodable, Identifiable, Sendable {
    var user: AdminUser
    let note: String?

    var id: String { user.id }
  }

  /// Puts a user changed on their own screen, such as a ban, back in the lists.
  mutating func replace(_ user: AdminUser) {
    for group in people.indices {
      for index in people[group].people.indices where people[group].people[index].id == user.id {
        people[group].people[index].user = user
      }
    }
  }
}
