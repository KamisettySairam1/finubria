import { Component, type ErrorInfo, type ReactNode } from "react";

const CHUNK_RELOAD_KEY = "app-chunk-reload-ts";
const RELOAD_COOLDOWN_MS = 30_000;

export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk \d+ failed|Unable to preload CSS/i.test(
    msg,
  );
}

export function tryAutoReloadOnce(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
    const now = Date.now();
    if (now - last < RELOAD_COOLDOWN_MS) return false;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    const url = new URL(window.location.href);
    url.searchParams.set("_v", String(now));
    window.location.replace(url.toString());
    return true;
  } catch {
    return false;
  }
}

type Props = {
  children: ReactNode;
  resetKey?: string;
};

type State = {
  hasError: boolean;
  isChunkError: boolean;
};

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (isChunkLoadError(error)) {
      tryAutoReloadOnce();
    }
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <section
        className="panel"
        role="alert"
        style={{
          maxWidth: 520,
          margin: "48px auto",
          padding: "28px 24px",
          textAlign: "center",
          display: "grid",
          gap: 12,
          justifyItems: "center",
        }}
      >
        <p className="eyebrow" style={{ margin: 0 }}>
          {this.state.isChunkError ? "NEW VERSION DEPLOYED" : "PAGE RECOVERY"}
        </p>
        <h2 style={{ margin: 0 }}>
          {this.state.isChunkError
            ? "Please reload to get the latest update"
            : "This page couldn't finish loading"}
        </h2>
        <p className="welcome-copy" style={{ margin: 0 }}>
          {this.state.isChunkError
            ? "A newer version of Finubria was just released while this tab was open. Tap reload to continue smoothly."
            : "A temporary error interrupted this screen. Reloading will bring everything back safely."}
        </p>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            const url = new URL(window.location.href);
            url.searchParams.set("_v", String(Date.now()));
            window.location.replace(url.toString());
          }}
        >
          Reload app
        </button>
      </section>
    );
  }
}
