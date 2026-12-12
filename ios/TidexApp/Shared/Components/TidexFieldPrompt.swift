import SwiftUI

extension TextField where Label == Text {
  init(tidexPrompt title: String, text: Binding<String>, axis: Axis = .horizontal) {
    self.init(
      title, text: text,
      prompt: Text(verbatim: title).foregroundStyle(Color.tidexTextMuted), axis: axis)
  }
}

extension SecureField where Label == Text {
  init(tidexPrompt title: String, text: Binding<String>) {
    self.init(
      title, text: text, prompt: Text(verbatim: title).foregroundStyle(Color.tidexTextMuted))
  }
}
