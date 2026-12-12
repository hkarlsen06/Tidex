// Admin screens are English only and skipped by the localization audit (see ios/Scripts/audit-strings.swift).
import SwiftUI

/// Admin sections. Deep links open the admin screen on `.feedback` or `.reports`.
enum AdminTab: String, CaseIterable, Identifiable, Hashable {
  case feedback
  case reports
  case stats
  case users
  case shares
  case broadcast
  case auditLog

  var id: String { rawValue }

  var title: String {
    switch self {
    case .feedback: return "Feedback"
    case .reports: return "Reports"
    case .stats: return "Stats"
    case .users: return "Users"
    case .shares: return "Shares"
    case .broadcast: return "Broadcast"
    case .auditLog: return "Audit log"
    }
  }

  var icon: String {
    switch self {
    case .feedback: return "bubble.left.and.text.bubble.right"
    case .reports: return "flag"
    case .stats: return "chart.bar.xaxis"
    case .users: return "person.2"
    case .shares: return "person.2.wave.2"
    case .broadcast: return "megaphone"
    case .auditLog: return "list.bullet.rectangle"
    }
  }

  var tint: Color {
    switch self {
    case .feedback: return .tidexBlueText
    case .reports: return .tidexError
    case .stats: return .tidexBlueText
    case .users: return .tidexPurple
    case .shares: return .tidexSuccess
    case .broadcast: return .tidexWarning
    case .auditLog: return .tidexTextSecondary
    }
  }
}

/// Admin home. Shows what needs attention and links to each admin tool.
struct AdminSettingsView: View {
  static let title = "Admin"

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var initialTab: AdminTab?
  var initialReportId: String?

  @State private var deepLinkedTab: AdminTab?
  @State private var deepLinkedReportID: String?
  @State private var didApplyDeepLink = false
  @State private var summary = Summary()
  @State private var errorMessage: String?
  @State private var activeUsers: AdminActiveUsersChart?
  @State private var activeUsersQuery: AdminUserQuery?
  @Environment(\.dismiss) private var dismiss

  private struct Summary {
    var users: Int?
    var unansweredFeedback: Int?
    var openReports: Int?
  }

  var body: some View {
    List {
      activeUsersSection

      Section {
        AdminInlineGroup(spacing: Spacing.xs) {
          statTile("Unanswered", value: summary.unansweredFeedback, tab: .feedback)
          statTile("Open reports", value: summary.openReports, tab: .reports)
          statTile("Users", value: summary.users, tab: .users)
        }
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
      }

      Group {
        Section("Inbox") {
          link(.feedback, count: summary.unansweredFeedback)
          link(.reports, count: summary.openReports)
        }

        Section("Insights") {
          link(.stats)
        }

        Section("People") {
          link(.users)
          link(.shares)
        }

        Section("Tools") {
          link(.broadcast)
          link(.auditLog)
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .tidexListBackground()
    .navigationTitle(Self.title)
    .navigationBarTitleDisplayMode(.inline)
    .navigationDestination(item: $deepLinkedTab) { tab in
      AdminDestination(tab: tab, initialReportID: deepLinkedReportID)
    }
    .navigationDestination(item: $activeUsersQuery) { query in
      AdminUsersView(query: query)
    }
    .onChange(of: deepLinkedTab) { _, tab in
      // The deep-linked report opens once. Later taps show the plain list.
      if tab == nil { deepLinkedReportID = nil }
    }
    .adminErrorAlert($errorMessage)
    .refreshable { await loadSummary() }
    .task {
      if !didApplyDeepLink {
        didApplyDeepLink = true
        deepLinkedReportID = initialReportId
        deepLinkedTab = initialTab
      }
      await loadSummary()
    }
    .onChange(of: ImpersonationManager.shared.isImpersonating) { _, isImpersonating in
      // The app now runs as the target user, so leave the admin screens.
      if isImpersonating { dismiss() }
    }
  }

  private var activeUsersSection: some View {
    Section("Users who opened the app") {
      AdminActiveUsersCharts(chart: activeUsers) { activeUsersQuery = $0 }
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
    }
  }

  private func link(_ tab: AdminTab, count: Int? = nil) -> some View {
    NavigationLink {
      AdminDestination(tab: tab, initialReportID: nil)
    } label: {
      LabeledContent {
        if let count, count > 0 {
          Text(count, format: .number)
            .font(.tidexCaption)
            .monospacedDigit()
            .foregroundStyle(tab == .reports ? Color.tidexTextOnDanger : Color.tidexTextOnBrand)
            .padding(.horizontal, Spacing.xs)
            .padding(.vertical, Spacing.micro)
            // The feedback tint is the light text blue, so its badge fills with the brand blue.
            .background(tab == .feedback ? Color.tidexBlue : tab.tint, in: Capsule())
        }
      } label: {
        Label {
          Text(tab.title).foregroundStyle(Color.tidexTextPrimary)
        } icon: {
          Image(systemName: tab.icon).foregroundStyle(tab.tint)
        }
      }
    }
  }

  private func statTile(_ title: String, value: Int?, tab: AdminTab) -> some View {
    Button {
      deepLinkedTab = tab
    } label: {
      AdminStatTile(title: title, value: value, icon: tab.icon, tint: tab.tint)
    }
    .buttonStyle(TidexPressStyle())
  }

  private func loadSummaryValue<T: Sendable>(
    _ load: @Sendable () async throws -> T
  ) async -> T? {
    do {
      return try await load()
    } catch {
      if !Task.isCancelled { errorMessage = error.localizedDescription }
      return nil
    }
  }

  private func loadSummary() async {
    async let users: AdminUsersPage? = loadSummaryValue {
      try await AdminAPI.users(page: 1, perPage: 1, search: nil)
    }
    async let feedback: [AdminFeedback]? = loadSummaryValue { try await AdminAPI.feedback() }
    async let reports: AdminReportsPage? = loadSummaryValue {
      try await AdminAPI.reports(status: .open, limit: 1)
    }
    async let chart: AdminActiveUsersChart? = loadSummaryValue {
      try await AdminAPI.activeUsersChart()
    }
    let (usersPage, feedbackItems, reportsPage, chartData) = await (users, feedback, reports, chart)
    MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
      if let chartData { activeUsers = chartData }
      summary = Summary(
        users: usersPage?.totalCount ?? summary.users,
        unansweredFeedback: feedbackItems?.count(where: { !$0.isAnswered })
          ?? summary.unansweredFeedback,
        openReports: reportsPage?.total ?? summary.openReports
      )
    }
  }
}

/// The screen for one admin tool.
private struct AdminDestination: View {
  let tab: AdminTab
  let initialReportID: String?

  var body: some View {
    switch tab {
    case .feedback: AdminFeedbackView()
    case .reports: AdminReportsView(initialReportID: initialReportID)
    case .stats: AdminStatsView()
    case .users: AdminUsersView()
    case .shares: AdminSharesView()
    case .broadcast: AdminBroadcastView()
    case .auditLog: AdminAuditLogView()
    }
  }
}

// MARK: - Shared components

/// A number with an icon and caption, shown in a row of three on the admin home and user screens.
struct AdminStatTile: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let title: String
  let value: Int?
  let icon: String
  let tint: Color

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      Image(systemName: icon)
        .font(.tidexFootnoteStrong)
        .foregroundStyle(tint)
        .accessibilityHidden(true)
      Group {
        if let value {
          Text(value, format: .number).contentTransition(reduceMotion ? .identity : .numericText())
        } else {
          Text(verbatim: "–")
        }
      }
      .font(.tidexTitle)
      .monospacedDigit()
      .foregroundStyle(Color.tidexTextPrimary)
      Text(title)
        .font(.tidexCaptionRegular)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .padding(Spacing.sm)
    .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.md))
    .contentShape(.rect(cornerRadius: CornerRadius.md))
    .accessibilityElement(children: .combine)
  }
}

/// Small colored capsule for statuses and roles.
struct AdminBadge: View {
  let text: String
  let color: Color

  init(_ text: String, color: Color) {
    self.text = text
    self.color = color
  }

  var body: some View {
    Text(text)
      .font(.tidexMicro.weight(.semibold))
      .foregroundStyle(color)
      .fixedSize(horizontal: false, vertical: true)
      .multilineTextAlignment(.center)
      .padding(.horizontal, Spacing.xs)
      .padding(.vertical, Spacing.micro)
      .background(color.opacity(0.09), in: .rect(cornerRadius: CornerRadius.md))
  }
}

/// A search field row plus result rows, for picking a user inside a List or Form section.
struct AdminUserSearchRows: View {
  var excluding: Set<String> = []
  let onSelect: (AdminUser) -> Void

  @State private var query = ""
  @State private var results: [AdminUser] = []
  @State private var isSearching = false
  @State private var completedQuery: String?
  @State private var searchFailed = false
  @FocusState private var isFocused: Bool

  private var trimmedQuery: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

  var body: some View {
    HStack {
      Image(systemName: "magnifyingglass")
        .foregroundStyle(Color.tidexTextMuted)
        .accessibilityHidden(true)
      TextField(tidexPrompt: "Name, email, phone or ID", text: $query)
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .focused($isFocused)
      Color.clear.frame(width: 20, height: 20)
        .overlay {
          if isSearching {
            ProgressView()
              .controlSize(.small)
              .accessibilityLabel(Text(.commonLoading))
          }
        }
    }
    .padding(Spacing.sm)
    .tidexFieldOutline(
      isFocused: isFocused, hasError: completedQuery == trimmedQuery && searchFailed
    )
    .task(id: trimmedQuery) { await search() }

    let matches = results.filter { !excluding.contains($0.id) }
    if completedQuery == trimmedQuery, !isSearching, matches.isEmpty {
      Text(searchFailed ? String(localized: .commonErrorLoadFailed) : "No matching users")
        .font(.tidexSubheadline)
        .foregroundStyle(searchFailed ? Color.tidexError : Color.tidexTextSecondary)
    }

    ForEach(matches) { user in
      Button {
        onSelect(user)
        query = ""
      } label: {
        HStack {
          AdminUserLabel(user: user)
          Spacer()
          Image(systemName: "plus.circle.fill")
            .foregroundStyle(Color.tidexBlueText)
            .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
    }
  }

  private func search() async {
    let query: String = trimmedQuery
    completedQuery = nil
    guard query.count >= 2 else {
      results = []
      return
    }
    try? await Task.sleep(for: .milliseconds(300))
    guard !Task.isCancelled else { return }
    isSearching = true
    defer { isSearching = false }
    let page: AdminUsersPage? = try? await AdminAPI.users(page: 1, perPage: 10, search: query)
    guard !Task.isCancelled else { return }
    completedQuery = query
    searchFailed = page == nil
    results = page?.users ?? []
  }
}

/// Name with email or phone underneath.
struct AdminUserLabel: View {
  let user: AdminUser

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.micro) {
      Text(user.displayName)
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)
        .fixedSize(horizontal: false, vertical: true)
      if let contact = user.contact {
        Text(contact)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .multilineTextAlignment(.leading)
    .accessibilityElement(children: .combine)
  }
}

extension View {
  /// Shows `message` in an alert and clears it on dismiss.
  func adminErrorAlert(_ message: Binding<String?>) -> some View {
    alert(
      "Something went wrong",
      isPresented: Binding(
        get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(message.wrappedValue ?? "")
    }
  }
}

/// Relative time such as "3 hours ago", or a dash when the date is missing.
struct AdminRelativeDate: View {
  let date: Date?

  var body: some View {
    if let date {
      Text(date, format: .relative(presentation: .named))
        .monospacedDigit()
        .fixedSize(horizontal: false, vertical: true)
    } else {
      Text(verbatim: "–")
    }
  }
}

#Preview {
  NavigationStack {
    AdminSettingsView()
  }
}
