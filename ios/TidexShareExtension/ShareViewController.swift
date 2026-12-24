// swiftlint:disable:next blanket_disable_command
// swiftlint:disable accessibility_trait_for_button
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable conditional_returns_on_newline explicit_acl explicit_top_level_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_type_interface file_types_order no_magic_numbers required_deinit
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable strict_fileprivate type_contents_order
import Observation
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import os

final class ShareViewController: UIViewController {
  private let viewModel = ShareExtensionViewModel()
  private var hostingController: UIHostingController<ShareRootView>?

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(SharedPalette.background)

    viewModel.configure(extensionContext: extensionContext)

    let hostingController = UIHostingController(rootView: ShareRootView(viewModel: viewModel))
    addChild(hostingController)
    hostingController.view.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(hostingController.view)

    NSLayoutConstraint.activate([
      hostingController.view.topAnchor.constraint(equalTo: view.topAnchor),
      hostingController.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      hostingController.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      hostingController.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
    ])

    hostingController.didMove(toParent: self)
    self.hostingController = hostingController

    Task {
      await viewModel.load()
    }
  }
}

@MainActor
@Observable
private final class ShareExtensionViewModel {
  var recipients: [ShareRecipient] = []
  var recipientSelection = ShareRecipientSelectionState()
  var messageText = ""
  var previewImage: UIImage?
  var isLoading = true
  var isSending = false
  var errorMessage: String?

  private weak var extensionContext: NSExtensionContext?
  private var sharedImageData: Data?
  /// One id for every attempt to send this share, so a retry can't deliver it twice.
  private var sendClientId = UUID().uuidString.lowercased()
  private var lastAttemptText: String?

  var canSend: Bool {
    selectedRecipient != nil && sharedImageData != nil && !isLoading && !isSending
  }

  var selectedRecipient: ShareRecipient? {
    recipientSelection.selectedRecipient(in: recipients)
  }

  func configure(extensionContext: NSExtensionContext?) {
    self.extensionContext = extensionContext
  }

  func load() async {
    isLoading = true
    errorMessage = nil

    do {
      async let recipientsTask = ShareExtensionMessagingClient.fetchRecipients()
      async let imageTask = loadSharedImage()

      let (recipients, imagePayload) = try await (recipientsTask, imageTask)
      self.recipients = recipients
      recipientSelection = ShareRecipientSelectionState()
      self.previewImage = imagePayload.image
      self.sharedImageData = imagePayload.data

      if recipients.isEmpty {
        errorMessage = String(localized: .shareErrorNoRecipients)
      }
    } catch {
      Logger(subsystem: "no.tidex.app", category: "ShareExtension")
        .error("Share operation failed: \(error.localizedDescription, privacy: .private)")
      if !Task.isCancelled, !UserFacingError.isCancellation(error),
        let loadingError = error as? ShareLoadingError
      {
        errorMessage = loadingError.errorDescription
      } else {
        errorMessage = UserFacingError.message(for: error)
      }
    }

    isLoading = false
  }

  func send() async {
    guard let recipient = selectedRecipient, let sharedImageData else { return }

    isSending = true
    errorMessage = nil
    // The server answers a known id with the message it stored, so a changed caption needs a
    // new one to be sent at all.
    if let lastAttemptText, lastAttemptText != messageText {
      sendClientId = UUID().uuidString.lowercased()
    }
    lastAttemptText = messageText

    do {
      try await ShareExtensionMessagingClient.sendSharedImage(
        to: recipient.id,
        message: messageText,
        imageData: sharedImageData,
        clientId: sendClientId
      )

      extensionContext?.completeRequest(returningItems: nil)
    } catch {
      Logger(subsystem: "no.tidex.app", category: "ShareExtension")
        .error("Share operation failed: \(error.localizedDescription, privacy: .private)")
      if !Task.isCancelled, !UserFacingError.isCancellation(error),
        let loadingError = error as? ShareLoadingError
      {
        errorMessage = loadingError.errorDescription
      } else {
        errorMessage = UserFacingError.message(for: error)
      }
      isSending = false
    }
  }

  func dismiss() {
    let error = NSError(domain: "TidexShareExtension", code: NSUserCancelledError)
    extensionContext?.cancelRequest(withError: error)
  }

  private func loadSharedImage() async throws -> (image: UIImage, data: Data) {
    guard let inputItems = extensionContext?.inputItems as? [NSExtensionItem] else {
      throw ShareLoadingError.missingInputItems
    }

    for item in inputItems {
      for provider in item.attachments ?? [] {
        guard provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) else {
          continue
        }

        if let data = try await provider.loadImageData(),
          let image = UIImage(data: data)
        {
          return (image, data)
        }
      }
    }

    throw ShareLoadingError.noSupportedImage
  }

  private enum ShareLoadingError: LocalizedError {
    case missingInputItems
    case noSupportedImage

    var errorDescription: String? {
      switch self {
      case .missingInputItems:
        return String(localized: .shareErrorMissingInput)

      case .noSupportedImage:
        return String(localized: .shareErrorNoSupportedImage)
      }
    }
  }
}

private struct ShareRootView: View {
  @Bindable var viewModel: ShareExtensionViewModel
  @FocusState private var isMessageFieldFocused: Bool
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  @State private var scrollPosition = ScrollPosition(edge: .top)

  var body: some View {
    NavigationStack {
      ZStack {
        SharedPalette.background.ignoresSafeArea()
        if viewModel.isLoading {
          ProgressView()
            .accessibilityLabel(Text(.shareAccessibilityLoading))
        } else {
          recipients
        }
      }
      .navigationTitle(String(localized: .shareTitle))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .shareActionDismiss), action: viewModel.dismiss)
        }

        ToolbarItem(placement: .confirmationAction) {
          sendButton
        }
      }
    }
    .tint(SharedPalette.blueText)
    .onChange(of: viewModel.errorMessage) { _, newMessage in
      if let newMessage {
        scrollPosition.scrollTo(edge: .top)
        AccessibilityNotification.Announcement(newMessage).post()
      }
    }
  }

  private var recipients: some View {
    ScrollView {
      VStack(spacing: 16) {
        if let errorMessage = viewModel.errorMessage {
          Label {
            Text(errorMessage).fixedSize(horizontal: false, vertical: true)
          } icon: {
            Image(systemName: "exclamationmark.circle.fill").accessibilityHidden(true)
          }
          .font(.subheadline)
          .foregroundStyle(SharedPalette.error)
          .padding(12)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(SharedPalette.error.opacity(0.08), in: .rect(cornerRadius: 16))
        }

        if let previewImage = viewModel.previewImage { composerRow(previewImage) }

        ShareRecipientPickerList(
          recipients: viewModel.recipients,
          selectionState: $viewModel.recipientSelection
        )
      }
      .disabled(viewModel.isSending)
      .shareContainerMargins()
      .padding(.vertical, 12)
    }
    .scrollPosition($scrollPosition)
    .scrollDismissesKeyboard(.interactively)
    .scrollBounceBehavior(.basedOnSize)
  }

  private var sendButton: some View {
    Button {
      Task { await viewModel.send() }
    } label: {
      Text(.shareActionSend)
        .font(.body.weight(.semibold))
        .opacity(viewModel.isSending ? 0 : 1)
        .overlay {
          if viewModel.isSending { ProgressView().accessibilityHidden(true) }
        }
    }
    .disabled(!viewModel.canSend)
    .accessibilityLabel(
      viewModel.isSending ? Text(.shareAccessibilitySending) : Text(.shareActionSend))
  }

  private var composerLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
      : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
  }

  private func composerRow(_ image: UIImage) -> some View {
    composerLayout {
      Image(uiImage: image)
        .resizable()
        .scaledToFit()
        .frame(width: 96, height: 128)
        .background(SharedPalette.surfaceSecondary)
        .clipShape(.rect(cornerRadius: 16))
        .accessibilityLabel(Text(.shareAccessibilityPreview))
      messageField
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var messageField: some View {
    TextField(
      String(localized: .sharePlaceholderMessage), text: $viewModel.messageText, axis: .vertical
    )
    .textInputAutocapitalization(.sentences)
    .autocorrectionDisabled(false)
    .font(.body)
    .textFieldStyle(.plain)
    .lineLimit(3...6)
    .focused($isMessageFieldFocused)
    .frame(maxWidth: .infinity, minHeight: 104, alignment: .topLeading)
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .background(
      RoundedRectangle(cornerRadius: 16, style: .continuous)
        .fill(SharedPalette.surfacePrimary)
    )
    .overlay {
      RoundedRectangle(cornerRadius: 16, style: .continuous)
        .strokeBorder(
          isMessageFieldFocused
            ? SharedPalette.blueText : SharedPalette.textSecondary.opacity(0.16),
          lineWidth: isMessageFieldFocused ? 2 : 1
        )
        .allowsHitTesting(false)
    }
    .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    .onTapGesture {
      isMessageFieldFocused = true
    }
  }
}

extension NSItemProvider {
  fileprivate func loadImageData() async throws -> Data? {
    do {
      if let fileData = try await loadImageFileData() {
        return fileData
      }
    } catch {
      // Fall back to data representation for providers that do not vend file URLs.
    }

    return try await loadImageDataRepresentation()
  }

  private func loadImageFileData() async throws -> Data? {
    try await withCheckedThrowingContinuation { continuation in
      loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, error in
        if let error {
          continuation.resume(throwing: error)
          return
        }

        guard let url else {
          continuation.resume(returning: nil)
          return
        }

        do {
          let data = try Data(contentsOf: url)
          continuation.resume(returning: data)
        } catch {
          continuation.resume(throwing: error)
        }
      }
    }
  }

  private func loadImageDataRepresentation() async throws -> Data? {
    try await withCheckedThrowingContinuation { continuation in
      loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, error in
        if let error {
          continuation.resume(throwing: error)
          return
        }

        continuation.resume(returning: data)
      }
    }
  }
}

extension View {
  /// The system container margin from iOS 27.1, and the 16pt iPhone margin on iOS 26.
  @ViewBuilder
  fileprivate func shareContainerMargins() -> some View {
    if #available(iOS 27.1, *) {
      contentMargins(for: .container, edges: .horizontal)
    } else {
      padding(.horizontal, 16)
    }
  }
}
