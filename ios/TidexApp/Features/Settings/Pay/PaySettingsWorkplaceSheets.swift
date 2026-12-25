import SwiftUI
import UIKit

struct PaySettingsSheet: View {
  let jobId: String?
  let workDate: Date
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      PaySettingsView(initialJobId: jobId, initialDate: workDate)
        .toolbar {
          ToolbarItem(placement: .confirmationAction) {
            Button(String(localized: .commonDone)) { dismiss() }
          }
        }
    }
    .presentationDetents([.large])
  }
}

/// A job's currency, shown without a picker because the server keeps the one it was created with.
struct JobCurrencySetting {
  let value: String
  let usesAgreement: Bool
}

struct EditWorkplaceSheet: View {
  @Environment(\.dismiss) private var dismiss

  let currency: JobCurrencySetting?
  let onSave: (String, String?) async -> Bool

  @State private var name: String
  @State private var selectedHex: String
  @State private var isSaving = false
  @State private var saveError: String?

  init(
    initialName: String,
    initialColorHex: String?,
    currency: JobCurrencySetting? = nil,
    onSave: @escaping (String, String?) async -> Bool
  ) {
    self.currency = currency
    self.onSave = onSave
    _name = State(initialValue: initialName)
    let validHex = initialColorHex.flatMap { WorkplaceColor.hexToUIColor($0) == nil ? nil : $0 }
    _selectedHex = State(initialValue: validHex ?? OnboardingData.defaultJobColor)
  }

  var body: some View {
    NavigationStack {
      formContent
        .tidexListBackground()
        .navigationTitle(String(localized: .settingsPayEditJobTitle))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
    }
  }

  private var formContent: some View {
    Form {
      Group {
        Section {
          TextField(tidexPrompt: String(localized: .settingsPayAddJobName), text: $name)
            .textInputAutocapitalization(.words)
            .accessibilityLabel(Text(.settingsPayAddJobName))
            .modifier(SettingsFormField())

          VStack(alignment: .leading, spacing: Spacing.xs) {
            Text(.settingsPayAddJobColorLabel)
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexTextSecondary)

            WorkplaceColorGrid(selectedHex: selectedHex) { selectedHex = $0 }
          }
        }

        if let currency {
          currencySection(currency)
        }

        if let saveError {
          Section {
            Text(saveError)
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexError)
              .announcesToVoiceOver(saveError)
          }
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
  }

  @ToolbarContentBuilder
  private var toolbarContent: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button(String(localized: .commonCancel)) {
        dismiss()
      }
      .disabled(isSaving)
    }
    ToolbarItem(placement: .confirmationAction) {
      TidexSaveButton(
        isSaving: isSaving, canSave: !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      ) {
        Task { await save() }
      }
    }
  }

  private func currencySection(_ currency: JobCurrencySetting) -> some View {
    Section {
      TidexValueRow {
        Text(.settingsPayGlobalCurrency)
          .foregroundStyle(Color.tidexTextPrimary)
      } value: {
        Text(CurrencyConfig.get(currency.value).label)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("edit-job.currency")
    } footer: {
      if currency.usesAgreement {
        Text(.settingsPayCurrencyTariffWarning)
      }
    }
  }

  private func save() async {
    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      saveError = String(localized: .settingsPayAddJobErrorName)
      return
    }

    isSaving = true
    let didSave = await onSave(trimmedName, selectedHex)
    isSaving = false

    if didSave {
      dismiss()
    } else if !Task.isCancelled {
      saveError = String(localized: .settingsPayErrorSaveFailed)
    }
  }
}

/// Blocks the screen until the user picks a workplace that still exists.
struct RequiredJobReselectionSheet: View {
  @Environment(\.dismiss) private var dismiss

  let jobs: [Job]
  let onSelect: (String) -> Void

  var body: some View {
    NavigationStack {
      jobList
        .tidexListBackground()
        .navigationTitle(String(localized: .settingsMenuPayLabel))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button(String(localized: .commonCancel)) { dismiss() }
          }
        }
    }
  }

  private var jobList: some View {
    List {
      Group {
        Section {
          Text(.settingsPayChooseJobUnavailable)
            .foregroundStyle(Color.tidexTextSecondary)
          ForEach(jobs) { job in
            Button {
              onSelect(job.id)
            } label: {
              WorkplaceNameText(
                name: job.name,
                colorHex: job.color,
                fallbackBadgeColor: .tidexBlue
              )
            }
            .buttonStyle(.plain)
          }
        } header: {
          HStack(spacing: Spacing.xxxs) {
            Image(systemName: "building.2")
              .font(.tidexCaptionRegular)
              .foregroundStyle(Color.tidexBlueText)
              .accessibilityHidden(true)
            Text(.settingsPayChooseJobTitle)
          }
          .textCase(nil)
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
  }
}
