import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '../components';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.VITE_ENABLE_DEBUG_LOGS === 'true') {
      console.error('KaraokeFlow ErrorBoundary caught error:', error, info);
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
      return;
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh w-full bg-canvas text-ink flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-crimson/40 bg-deck p-6">
          <div className="flex items-center gap-3 text-crimson">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h1 className="text-base font-semibold text-ink">Playback console hit an error</h1>
          </div>
          <p className="mt-2 text-sm text-muted leading-relaxed">
            The interface stopped to prevent corrupted state. Reload to restore your session.
          </p>
          <pre className="mt-4 rounded-lg border border-seam bg-canvas p-3 text-xs text-muted overflow-x-auto kf-tabular select-text">
            {this.state.errorMessage}
          </pre>
          <div className="mt-5 flex justify-end">
            <Button
              variant="primary"
              onClick={this.handleReset}
              leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            >
              Reload app
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
