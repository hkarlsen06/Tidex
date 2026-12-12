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

/// A job's currency. Agreement pay is in Norwegian kroner, so a job with it can't change.
struct JobCurrencySetting {
  let value: String
  let canChange: Bool
  let save: (String) async -> Void
}

struct EditWorkplaceSheet: View {
  @Environment(\.dismiss) private var dismiss

  let currency: JobCurrencySetting?
  let onSave: (String, String?) async -> Bool

  @State private var name: String
  @State private var selectedColor: Color
  @State private var selectedCurrency: String
  @State private var showingCurrencyPicker = false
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
    _selectedCurrency = State(initialValue: currency?.value ?? "kr")
    _name = State(initialValue: initialName)
    _selectedColor = State(
      initialValue: Self.colorFromHex(initialColorHex)
        ?? Color(red: 59 / 255, green: 130 / 255, blue: 246 / 255)
    )
  }

  var body: some View {
    NavigationStack {
      formContent
        .tidexListBackground()
        .navigationTitle(String(localized: .settingsPayEditJobTitle))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .sheet(isPresented: $showingCurrencyPicker) {
          CurrencyPickerSheet(
            selectedCurrency: $selectedCurrency, isPresented: $showingCurrencyPicker
          )
          .presentationDetents([.medium, .large])
          .presentationDragIndicator(.visible)
        }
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

            WorkplaceColorGrid(selectedHex: Self.normalizedHex(from: selectedColor)) { hex in
              selectedColor = Self.colorFromHex(hex) ?? .tidexBlue
            }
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
      Button {
        showingCurrencyPicker = true
      } label: {
        HStack(spacing: Spacing.xs) {
          TidexValueRow {
            Text(.settingsPayGlobalCurrency)
              .foregroundStyle(Color.tidexTextPrimary)
          } value: {
            Text(CurrencyConfig.get(selectedCurrency).label)
              .foregroundStyle(Color.tidexTextSecondary)
          }
          Image(systemName: currency.canChange ? "chevron.forward" : "lock.fill")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .disabled(!currency.canChange)
      .accessibilityIdentifier("edit-job.currency")
    } footer: {
      if !currency.canChange {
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
    let didSave = await onSave(trimmedName, Self.normalizedHex(from: selectedColor))
    if didSave, let currency, currency.canChange, selectedCurrency != currency.value {
      await currency.save(selectedCurrency)
    }
    isSaving = false

    if didSave {
      dismiss()
    } else if !Task.isCancelled {
      saveError = String(localized: .settingsPayErrorSaveFailed)
    }
  }

  private static func normalizedHex(from color: Color) -> String? {
    let uiColor = UIColor(color)
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    var alpha: CGFloat = 0

    guard uiColor.getRed(&red, green: &green, blue: &blue, alpha: &alpha) else {
      return nil
    }

    return String(
      format: "#%02X%02X%02X",
      Int((red * 255).rounded()),
      Int((green * 255).rounded()),
      Int((blue * 255).rounded())
    )
  }

  private static func colorFromHex(_ hex: String?) -> Color? {
    guard var hex else { return nil }
    hex = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if hex.hasPrefix("#") {
      hex.removeFirst()
    }
    guard hex.count == 6, let int = Int(hex, radix: 16) else {
      return nil
    }
    let red = Double((int >> 16) & 0xFF) / 255.0
    let green = Double((int >> 8) & 0xFF) / 255.0
    let blue = Double(int & 0xFF) / 255.0
    return Color(red: red, green: green, blue: blue)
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
