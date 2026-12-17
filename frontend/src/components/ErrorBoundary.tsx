import { Component, type ReactNode } from "react";
import { ErrorState } from "@/components/feedback";

/** A rendering fault in one page stays in that page; the shell and navigation keep working. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <ErrorState title="This page failed to render" message={this.state.error.message}
        onRetry={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}
