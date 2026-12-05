import { Component, type ReactNode, Suspense } from "react";

/**
 * A lazily loaded extra, such as a notice host, that the app works without. Until its code loads it
 * shows nothing. If the code can't load, as offline, it stays away until the next page load
 * instead of taking the whole app down with it.
 */
export class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}
