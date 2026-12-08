import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCw } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary, type Language } from '../../i18n';

interface ErrorBoundaryInnerProps {
  children: ReactNode;
  language: Language;
  resetKey?: string;
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

/**
 * Pure class-based React Error Boundary with bilingual fallback card
 * and graceful recovery so a runtime or WebGL failure never causes a blank screen.
 */
export class ErrorBoundaryInner extends Component<
  ErrorBoundaryInnerProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryInnerProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || null,
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error handled cleanly via fallback UI without console spam.
  }

  componentDidUpdate(prevProps: ErrorBoundaryInnerProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const t = getDictionary(this.props.language);

    return (
      <div
        role="alert"
        className="flex min-h-[50dvh] w-full items-center justify-center p-6 bg-bg text-text"
      >
        <div className="w-full max-w-md rounded-[var(--radius-xl)] border border-hairline bg-surface p-7 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-status-reported-bg text-status-reported border border-status-reported/30">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-text">
              {t.errorBoundary.title}
            </h1>
            <p className="text-xs sm:text-sm leading-relaxed text-text-secondary">
              {t.errorBoundary.body}
            </p>
            {this.state.errorMessage && (
              <p className="mt-2 rounded-lg border border-hairline bg-bg px-3 py-1.5 text-[11px] font-mono text-text-secondary break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-pill)] bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover cursor-pointer transition-colors"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              <span>{t.errorBoundary.reload}</span>
            </button>
            {this.props.onGoHome && (
              <button
                type="button"
                onClick={() => {
                  this.handleReload();
                  this.props.onGoHome?.();
                }}
                className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-pill)] border border-hairline bg-bg px-4 text-sm font-medium text-text hover:bg-surface-elevated cursor-pointer transition-colors"
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                <span>{t.errorBoundary.goHome}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onGoHome?: () => void;
}

export function ErrorBoundary({ children, resetKey, onGoHome }: ErrorBoundaryProps) {
  const language = useAppStore((s) => s.language);
  return (
    <ErrorBoundaryInner language={language} resetKey={resetKey} onGoHome={onGoHome}>
      {children}
    </ErrorBoundaryInner>
  );
}
