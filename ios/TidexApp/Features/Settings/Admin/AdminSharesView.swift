import SwiftUI

struct AdminSharesView: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var query: String
  @State private var shares: [AdminShare]?
  @State private var total = 0
  @State private var pendingDelete: AdminShare?
  @State private var editing: AdminShare?
  @State private var isCreating = false
  @State private var errorMessage: String?
  @State private var loadFailed = false

  init(initialSearch: String = "") {
    _query = State(initialValue: initialSearch)
  }

  var body: some View {
    List {
      Section {
        ForEach(shares ?? []) { share in
          Button {
            editing = share
          } label: {
            AdminShareRow(share: share)
          }
          .swipeActions {
            SwipeDeleteButton(title: "Delete") { pendingDelete = share }
          }
        }
      } header: {
        if let shares, !shares.isEmpty {
          Text(total > shares.count ? "\(shares.count) of \(total) shares" : "\(total) shares")
            .monospacedDigit()
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .tidexListBackground()
    .overlay {
      if shares == nil || (loadFailed && shares?.isEmpty == true) {
        AdminLoadPlaceholder(failed: loadFailed, retry: load)
      } else if shares?.isEmpty == true {
        if query.isEmpty {
          ContentUnavailableView("No shares", systemImage: "person.2.slash")
        } else {
          ContentUnavailableView.search(text: query)
        }
      }
    }
    .navigationTitle("Shares")
    .navigationBarTitleDisplayMode(.inline)
    .searchable(
      text: $query, placement: .navigationBarDrawer(displayMode: .always),
      prompt: "Name, email, phone or ID"
    )
    .toolbar {
      ToolbarItem(placement: .primaryAction) {
        Button("New share", systemImage: "plus") { isCreating = true }
      }
    }
    .sheet(isPresented: $isCreating) {
      AdminCreateShareSheet { await load() }
    }
    .sheet(item: $editing) { share in
      AdminEditShareSheet(share: share) { await load() }
    }
    .confirmationDialog(
      "Delete this share?",
      isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
      titleVisibility: .visible,
      presenting: pendingDelete
    ) { share in
      Button("Delete", role: .destructive) { delete(share) }
    } message: { share in
      Text("\(share.viewerDisplayName) will no longer see \(share.ownerDisplayName)'s shifts.")
    }
    .task(id: query) {
      if shares != nil {
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
      }
      await load()
    }
    .refreshable { await load() }
    .adminErrorAlert($errorMessage)
  }

  private func load() async {
    do {
      let page: AdminSharesPage = try await AdminAPI.shares(search: query.nilIfBlank)
      guard !Task.isCancelled else { return }
      shares = page.shares ?? []
      loadFailed = false
      total = page.totalCount ?? 0
    } catch {
      guard !Task.isCancelled else { return }
      shares = shares ?? []
      loadFailed = true
      errorMessage = error.localizedDescription
    }
  }

  private func delete(_ share: AdminShare) {
    Task {
      do {
        try await AdminAPI.deleteShare(id: share.id)
        Haptics.play(.success)
        MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
          shares?.removeAll { $0.id == share.id }
        }
        total -= 1
      } catch {
        Haptics.play(.error)
        errorMessage = error.localizedDescription
      }
    }
  }
}

private struct AdminShareRow: View {
  let share: AdminShare

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Spacing.xxs) {
          people(arrow: "arrow.forward")
        }
        VStack(alignment: .leading, spacing: Spacing.micro) {
          people(arrow: "arrow.down")
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      .font(.tidexLabel)
      .multilineTextAlignment(.leading)

      TidexValueRow {
        AdminInlineGroup {
          if share.showEarnings {
            AdminBadge("Earnings", color: .tidexSuccess)
          }
          if share.blocked {
            AdminBadge("Hidden", color: .tidexError)
          }
          if share.muted {
            AdminBadge("Muted", color: .tidexWarning)
          }
        }
      } value: {
        AdminRelativeDate(date: share.created)
          .font(.tidexMicro)
          .foregroundStyle(Color.tidexTextMuted)
      }
    }
    .padding(.vertical, Spacing.micro)
  }

  @ViewBuilder
  private func people(arrow: String) -> some View {
    Text(share.ownerDisplayName)
      .foregroundStyle(Color.tidexTextPrimary)
    Image(systemName: arrow)
      .font(.tidexCaptionStrong)
      .foregroundStyle(Color.tidexTextMuted)
      .accessibilityLabel("shares with")
    Text(share.viewerDisplayName)
      .foregroundStyle(Color.tidexTextPrimary)
  }
}

private struct AdminCreateShareSheet: View {
  let onCreated: () async -> Void

  @State private var owner: AdminUser?
  @State private var viewer: AdminUser?
  @State private var showEarnings = true
  @State private var isSaving = false
  @State private var errorMessage: String?
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      Form {
        Group {
          pickerSection(
            "Owner", footer: "The person whose shifts are shared.", selection: $owner, other: viewer
          )
          pickerSection(
            "Viewer", footer: "The person who sees the owner's shifts.", selection: $viewer,
            other: owner)
          Section {
            Toggle("Show earnings", isOn: $showEarnings)
          }
        }
        .listRowBackground(Color.tidexSurfacePrimary)
      }
      .tidexListBackground()
      .navigationTitle("New share")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel", role: .cancel) { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          AdminToolbarButton(
            title: "Create", isBusy: isSaving, isDisabled: owner == nil || viewer == nil,
            action: create)
        }
      }
      .adminErrorAlert($errorMessage)
    }
  }

  private func pickerSection(
    _ title: String, footer: String, selection: Binding<AdminUser?>, other: AdminUser?
  ) -> some View {
    Section {
      if let user = selection.wrappedValue {
        HStack {
          AdminUserLabel(user: user)
          Spacer()
          Button {
            selection.wrappedValue = nil
          } label: {
            Image(systemName: "xmark.circle.fill")
              .foregroundStyle(Color.tidexTextMuted)
              .frame(minWidth: 44, minHeight: 44)
              .contentShape(Rectangle())
          }
          .buttonStyle(TidexPressStyle())
          .accessibilityLabel("Change")
        }
      } else {
        AdminUserSearchRows(excluding: Set([other?.id].compactMap { $0 })) {
          selection.wrappedValue = $0
        }
      }
    } header: {
      Text(title)
    } footer: {
      Text(footer)
    }
  }

  private func create() {
    guard let owner, let viewer else { return }
    Task {
      isSaving = true
      defer { isSaving = false }
      do {
        try await AdminAPI.createShare(
          ownerID: owner.id, viewerID: viewer.id, showEarnings: showEarnings)
        Haptics.play(.success)
        await onCreated()
        dismiss()
      } catch {
        Haptics.play(.error)
        errorMessage = error.localizedDescription
      }
    }
  }
}

private struct AdminEditShareSheet: View {
  let share: AdminShare
  let onSaved: () async -> Void

  @State private var showEarnings: Bool
  @State private var blocked: Bool
  @State private var muted: Bool
  @State private var isSaving = false
  @State private var errorMessage: String?
  @Environment(\.dismiss) private var dismiss

  init(share: AdminShare, onSaved: @escaping () async -> Void) {
    self.share = share
    self.onSaved = onSaved
    _showEarnings = State(initialValue: share.showEarnings)
    _blocked = State(initialValue: share.blocked)
    _muted = State(initialValue: share.muted)
  }

  private var hasChanges: Bool {
    showEarnings != share.showEarnings || blocked != share.blocked || muted != share.muted
  }

  var body: some View {
    NavigationStack {
      Form {
        Group {
          Section {
            LabeledContent("Owner", value: share.ownerDisplayName)
            LabeledContent("Viewer", value: share.viewerDisplayName)
          } footer: {
            Text("To change who is in the share, delete it and create a new one.")
          }
          Section {
            Toggle("Show earnings", isOn: $showEarnings)
            Toggle("Hidden", isOn: $blocked)
            Toggle("Muted", isOn: $muted)
          }
        }
        .listRowBackground(Color.tidexSurfacePrimary)
      }
      .tidexListBackground()
      .navigationTitle("Edit share")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbar }
      .adminErrorAlert($errorMessage)
    }
  }

  @ToolbarContentBuilder private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button("Cancel", role: .cancel) { dismiss() }
    }
    ToolbarItem(placement: .confirmationAction) {
      AdminToolbarButton(title: "Save", isBusy: isSaving, isDisabled: !hasChanges, action: save)
    }
  }

  private func save() {
    Task {
      isSaving = true
      defer { isSaving = false }
      do {
        try await AdminAPI.updateShare(
          id: share.id, showEarnings: showEarnings, blocked: blocked, muted: muted)
        Haptics.play(.success)
        await onSaved()
        dismiss()
      } catch {
        Haptics.play(.error)
        errorMessage = error.localizedDescription
      }
    }
  }
}
