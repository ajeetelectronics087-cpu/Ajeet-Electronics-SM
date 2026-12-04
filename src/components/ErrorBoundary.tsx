import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let displayMsg = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(displayMsg);
      if (parsed && parsed.error && parsed.operationType) {
        displayMsg = `Firebase ${parsed.operationType} error on "${parsed.path || 'unknown'}": ${parsed.error}`;
      }
    } catch {
      // keep original message
    }
    return { hasError: true, message: displayMsg };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen grid place-items-center bg-[#f7f9fc] p-6">
          <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-7 shadow-lg text-center">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-red-50 text-2xl text-red-600">
              ⚠
            </div>
            <h2 className="text-xl font-extrabold text-[#202938]">Something went wrong</h2>
            <p className="mt-2 text-sm text-[#64748b] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#347ee8] px-5 py-2.5 text-sm font-bold text-white shadow hover:bg-[#2868c7]"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
