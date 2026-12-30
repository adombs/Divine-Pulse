/**
 * Keeps a failure where it happens: a section or a window that fails says so in its own space, with Try again and
 * Copy details, and the rest of the page keeps working. Around the whole page it also offers Reload.
 */
import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { api } from "../api";
import { errorReport, failedPlace, type FailedScope } from "../errorReport";

interface Props {
  children: ReactNode;
  /** A change (the page, the route) clears a failure and draws the children again. */
  resetKey?: unknown;
  /** What fails: the page (the default), a section of it, or a window over it. */
  scope?: FailedScope;
  /** The section's, window's or page's name, for the message and the details. */
  name?: string;
}

interface State {
  error: unknown;
  componentStack: string | null;
  /** Bumped by Try again, so the children mount afresh. */
  attempt: number;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, componentStack: null, attempt: 0 };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error("Unknown error") };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`${failedPlace(this.props.scope ?? "page", this.props.name)} failed`, error, info);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.retry();
  }

  retry = () => this.setState((s) => ({ error: null, componentStack: null, attempt: s.attempt + 1 }));

  render() {
    const { error, componentStack, attempt } = this.state;
    if (error) {
      return <FailedNotice scope={this.props.scope ?? "page"} name={this.props.name} error={error} componentStack={componentStack} onRetry={this.retry} />;
    }
    return <ErrorAttempt key={attempt}>{this.props.children}</ErrorAttempt>;
  }
}

/** Remounts what it holds when its key changes (Try again). */
function ErrorAttempt({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

let version: Promise<string | null> | null = null;
const appVersion = () => (version ??= api.about().then((a) => a.version, () => null));

/** What a failed part shows in its place. */
export function FailedNotice({ scope, name, error, componentStack, onRetry }: {
  scope: FailedScope;
  name?: string;
  error: unknown;
  componentStack?: string | null;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      const report = errorReport({ error, componentStack, scope, name, version: await appVersion(), location: window.location.hash || undefined });
      await navigator.clipboard.writeText(report);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied("idle"), 2000);
  };
  return (
    <div className={`notice failed-notice failed-${scope}`} role="alert">
      <span>Something went wrong {scope === "page" ? "on" : "in"} {failedPlace(scope, name)}.{scope === "page" ? "" : " The rest of the page still works."}</span>
      <span className="failed-actions">
        <button type="button" className="btn small" onClick={onRetry}>Try again</button>
        <button type="button" className="btn small" onClick={() => void copy()}>
          {copied === "copied" ? "Copied" : copied === "failed" ? "Couldn't copy" : "Copy details"}
        </button>
        {scope === "page" && <button type="button" className="btn small" onClick={() => window.location.reload()}>Reload</button>}
      </span>
    </div>
  );
}
