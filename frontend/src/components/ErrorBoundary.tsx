import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("CoinLeague render error", error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="shell flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-muted">Unexpected error</p>
        <h1 className="mt-2 font-display text-3xl font-semibold">Something broke on this page.</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
          The rest of CoinLeague is fine. Reload the page, or head back to the fixture list.
        </p>
        <button
          onClick={() => {
            this.setState({ error: null });
            window.location.reload();
          }}
          className="mt-5 inline-flex h-11 items-center gap-2 rounded bg-action-600 px-4 text-[13px] font-semibold text-[#f7f3e9] hover:bg-action-700 dark:bg-action-300 dark:text-[#0d1a2b]"
        >
          <RefreshCw className="h-4 w-4" /> Reload
        </button>
      </div>
    );
  }
}
